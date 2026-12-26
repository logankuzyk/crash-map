import hashlib
import io
import json
import shutil
import sys
import urllib.request
from pathlib import Path
from typing import NoReturn

import pytest

from crash_import.background_map import main

FAKE_PMTILES = """
import json
import os
import sys
from pathlib import Path

step, *args = sys.argv[1:]
with Path(os.environ["COMMAND_LOG"]).open("a") as log:
    print(json.dumps([step, *args]), file=log)
if step == os.environ.get("FAIL_STEP"):
    sys.exit(1)
if step == "extract":
    region = Path(args[2].removeprefix("--region="))
    with Path(os.environ["COMMAND_LOG"]).with_name("regions").open("a") as log:
        print(json.dumps(json.loads(region.read_text())), file=log)
    Path(args[1]).write_bytes(b"piece")
elif step == "merge":
    assert all(Path(piece).read_bytes() == b"piece" for piece in args[:-1])
    with Path(args[-1]).open("wb") as archive:
        archive.write(b"merged")
        archive.truncate(int(os.environ.get("ARCHIVE_SIZE", "6")))
elif step == "verify":
    with Path(args[0]).open("rb") as archive:
        assert archive.read(6) == b"merged"
else:
    sys.exit(2)
"""


@pytest.fixture
def output(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    pmtiles = tmp_path / "pmtiles"
    pmtiles.write_text(f"#!{sys.executable}\n{FAKE_PMTILES}")
    pmtiles.chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setenv("COMMAND_LOG", str(tmp_path / "commands"))
    monkeypatch.setenv("CRASH_MAP_DATA", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["build-background-map", "--build", "20261224"])
    usage = shutil.disk_usage(tmp_path)._replace(free=4_000_000_000)
    monkeypatch.setattr(shutil, "disk_usage", lambda _: usage)

    def unexpected_request(*args: object, **kwargs: object) -> NoReturn:
        raise AssertionError("An explicit build date should skip the build index")

    monkeypatch.setattr("urllib.request.urlopen", unexpected_request)
    return tmp_path / "background-map"


def test_builds_and_verifies_the_archive(output: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "argv", ["build-background-map"])
    catalog = b'[{"key":"20261224.pmtiles"},{"key":"20261201.pmtiles"},{"key":"latest.pmtiles"}]'

    def build_list(request: urllib.request.Request, timeout: float) -> io.BytesIO:
        assert request.full_url == "https://build-metadata.protomaps.dev/builds.json"
        assert request.get_header("User-agent", "").startswith("crash-map")
        return io.BytesIO(catalog)

    monkeypatch.setattr("urllib.request.urlopen", build_list)
    main()

    commands = [json.loads(line) for line in (output.parent / "commands").read_text().splitlines()]
    assert [cmd[0] for cmd in commands] == ["extract", "extract", "merge", "verify"]
    province, urban, merge, verify = commands
    assert {province[1], urban[1]} == {"https://build.protomaps.com/20261224.pmtiles"}
    assert Path(province[2]).parent.parent == output
    assert province[4:] == ["--maxzoom=12"]
    assert urban[4:] == ["--minzoom=13", "--maxzoom=15"]
    regions = [json.loads(line) for line in (output.parent / "regions").read_text().splitlines()]
    assert regions[0]["type"] == "MultiPolygon"
    assert regions[1]["type"] == "MultiPolygon"
    boxes = [(ring[0], ring[2]) for (ring,) in regions[1]["coordinates"]]
    assert boxes == [
        ([-123.6, 48.95], [-121.2, 49.75]),
        ([-123.75, 48.3], [-123.2, 48.75]),
        ([-124.2, 48.75], [-123.65, 49.3]),
        ([-119.75, 49.4], [-119.05, 50.4]),
        ([-120.6, 50.55], [-120.0, 50.85]),
        ([-123.0, 53.75], [-122.5, 54.05]),
        ([-125.4, 49.6], [-124.8, 50.1]),
    ]
    assert merge[1:-1] == [province[2], urban[2]]
    assert verify[1:] == [merge[-1]]
    assert (output / "bc.pmtiles").read_bytes() == b"merged"
    assert json.loads((output / "background-map.json").read_text()) == {
        "build": "20261224",
        "size_bytes": 6,
        "sha256": hashlib.sha256(b"merged").hexdigest(),
    }
    assert sorted(path.name for path in output.iterdir()) == ["background-map.json", "bc.pmtiles"]


@pytest.mark.parametrize(
    ("variable", "value", "message"),
    [
        ("FAIL_STEP", "extract", "extract failed"),
        ("FAIL_STEP", "merge", "merge failed"),
        ("FAIL_STEP", "verify", "verify failed"),
        ("ARCHIVE_SIZE", "512000000", "512,000,000 bytes"),
    ],
)
def test_failed_build_keeps_the_previous_archive(
    output: Path, monkeypatch: pytest.MonkeyPatch, variable: str, value: str, message: str
) -> None:
    output.mkdir()
    (output / "bc.pmtiles").write_bytes(b"previous archive")
    (output / "background-map.json").write_text("previous record")
    monkeypatch.setenv(variable, value)

    with pytest.raises(SystemExit, match=message):
        main()

    assert (output / "bc.pmtiles").read_bytes() == b"previous archive"
    assert (output / "background-map.json").read_text() == "previous record"
    assert sorted(path.name for path in output.iterdir()) == ["background-map.json", "bc.pmtiles"]


def test_missing_pmtiles(output: Path) -> None:
    (output.parent / "pmtiles").unlink()
    with pytest.raises(SystemExit, match="brew install pmtiles"):
        main()


def test_checks_free_space_before_extracting(output: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    usage = shutil.disk_usage(output.parent)._replace(free=3_399_999_999)
    monkeypatch.setattr(shutil, "disk_usage", lambda _: usage)
    with pytest.raises(SystemExit, match="free space"):
        main()
    assert not (output.parent / "commands").exists()
