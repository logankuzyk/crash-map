import csv
import gzip
import json
import sys
import zipfile
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread

import pytest
from tableauhyperapi import (
    Connection,
    CreateMode,
    HyperProcess,
    Inserter,
    SqlType,
    TableDefinition,
    Telemetry,
)

from crash_import import cli, edition
from crash_import.crash_table import COLUMNS, TABLE, Counts
from crash_import.edition import import_edition
from crash_import.errors import ImportStopped

SQL_TYPES = {"BIG_INT": SqlType.big_int, "DOUBLE": SqlType.double, "TEXT": SqlType.text}
CRASH_FILE = "Data/ICBC Reported Crashes.twb Files/2021-2025 public data set.hyper"
NAME = "2021-2025_2026-05-26"

LOCATED = {
    "DATE_OF_LOSS_YEAR": 2025,
    "TOTAL_CRASHES": 3,
    "TOTAL_VICTIMS": 0,
    "LATITUDE": 49.228116,
    "LONGITUDE": -122.998531,
    "ROAD_LOCATION_DESCRIPTION": 'KINGSWAY, "THE" & MAIN ST',
}
UNLOCATED = LOCATED | {"TOTAL_CRASHES": 1, "LATITUDE": None, "LONGITUDE": None}


def make_workbook(
    path: Path,
    rows: list[dict[str, object]],
    columns: dict[str, str] = COLUMNS,
    crash_file: str = CRASH_FILE,
    rest: str = "",
) -> Path:
    hyper = path.with_suffix(".hyper")
    definition = TableDefinition(
        TABLE, [TableDefinition.Column(name, SQL_TYPES[type_]()) for name, type_ in columns.items()]
    )
    with (
        HyperProcess(
            Telemetry.DO_NOT_SEND_USAGE_DATA_TO_TABLEAU, parameters={"log_config": ""}
        ) as process,
        Connection(process.endpoint, hyper, CreateMode.CREATE_AND_REPLACE) as connection,
    ):
        connection.catalog.create_schema(TABLE.schema_name)
        connection.catalog.create_table(definition)
        with Inserter(connection, definition) as inserter:
            blank = {name: "N" if type_ == "TEXT" else 0 for name, type_ in columns.items()}
            inserter.add_rows([(blank | row)[name] for name in columns] for row in rows)
            inserter.execute()
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("ICBC Reported Crashes.twb", rest)
        info = zipfile.ZipInfo(crash_file, date_time=(2026, 5, 26, 9, 33, 0))
        archive.writestr(info, hyper.read_bytes())
    return path


@pytest.fixture(autouse=True)
def no_checked_counts(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(edition, "CHECKED_COUNTS", {})


def test_exports_every_row_and_counts_crashes_not_rows(tmp_path: Path) -> None:
    workbook = make_workbook(tmp_path / "a.twbx", [LOCATED, UNLOCATED])

    imported = import_edition(workbook, tmp_path / "data")

    assert imported.folder == tmp_path / "data" / "editions" / NAME
    assert imported.counts == Counts(rows=2, crashes=4, located_rows=1)
    with gzip.open(imported.export, "rt", newline="") as file:
        located, unlocated = csv.DictReader(file)
    assert list(located) == list(COLUMNS)
    assert located["LATITUDE"] == "49.228116"
    assert located["ROAD_LOCATION_DESCRIPTION"] == 'KINGSWAY, "THE" & MAIN ST'
    assert unlocated["LATITUDE"] == ""


def test_keeps_the_workbook_untouched(tmp_path: Path) -> None:
    workbook = make_workbook(tmp_path / "a.twbx", [LOCATED])

    imported = import_edition(workbook, tmp_path / "data")

    assert imported.workbook.read_bytes() == workbook.read_bytes()


def test_importing_an_edition_again_keeps_the_first_copy(tmp_path: Path) -> None:
    first = make_workbook(tmp_path / "a.twbx", [LOCATED])
    # As Tableau does, change the workbook but not the crash data in it.
    again = tmp_path / "b.twbx"
    with zipfile.ZipFile(first) as source, zipfile.ZipFile(again, "w") as target:
        target.writestr("ICBC Reported Crashes.twb", "rebuilt")
        target.writestr(source.getinfo(CRASH_FILE), source.read(CRASH_FILE))

    assert import_edition(first, tmp_path / "data").is_new
    imported = import_edition(again, tmp_path / "data")

    assert not imported.is_new
    assert imported.workbook.read_bytes() == first.read_bytes()


def test_a_kept_edition_can_be_exported_again(tmp_path: Path) -> None:
    kept = import_edition(make_workbook(tmp_path / "a.twbx", [LOCATED]), tmp_path / "data")
    kept.export.unlink()

    import_edition(kept.workbook, tmp_path / "data")

    assert kept.export.exists()


def test_never_replaces_an_edition_with_different_data(tmp_path: Path) -> None:
    first = make_workbook(tmp_path / "a.twbx", [LOCATED])
    kept = import_edition(first, tmp_path / "data")

    with pytest.raises(ImportStopped, match="different copy"):
        import_edition(make_workbook(tmp_path / "b.twbx", [UNLOCATED]), tmp_path / "data")

    assert kept.workbook.read_bytes() == first.read_bytes()


def test_an_interrupted_import_still_never_replaces_the_kept_edition(tmp_path: Path) -> None:
    first = make_workbook(tmp_path / "a.twbx", [LOCATED])
    kept = import_edition(first, tmp_path / "data")
    (kept.folder / "edition.json").unlink()

    with pytest.raises(ImportStopped, match="different copy"):
        import_edition(make_workbook(tmp_path / "b.twbx", [UNLOCATED]), tmp_path / "data")

    assert kept.workbook.read_bytes() == first.read_bytes()


def test_repairs_a_record_that_was_cut_short(tmp_path: Path) -> None:
    workbook = make_workbook(tmp_path / "a.twbx", [LOCATED])
    kept = import_edition(workbook, tmp_path / "data")
    (kept.folder / "edition.json").write_text("{")

    import_edition(workbook, tmp_path / "data")

    record = json.loads((kept.folder / "edition.json").read_text())
    assert record["counts"] == {"rows": 1, "crashes": 3, "located_rows": 1}


def test_stops_when_the_columns_change_but_keeps_the_workbook(tmp_path: Path) -> None:
    columns = {name: type_ for name, type_ in COLUMNS.items() if name != "CYCLIST_FLAG"}
    columns |= {"BICYCLE_FLAG": "TEXT", "TOTAL_VICTIMS": "TEXT"}
    row = LOCATED | {"TOTAL_VICTIMS": "0"}
    workbook = make_workbook(tmp_path / "a.twbx", [row], columns)

    with pytest.raises(ImportStopped) as stopped:
        import_edition(workbook, tmp_path / "data")

    message = str(stopped.value)
    assert "missing: CYCLIST_FLAG" in message
    assert "new: BICYCLE_FLAG (TEXT)" in message
    assert "changed type: TOTAL_VICTIMS was BIG_INT, now TEXT" in message
    folder = tmp_path / "data" / "editions" / NAME
    assert sorted(file.name for file in folder.iterdir()) == ["workbook.twbx"]


def test_stops_when_the_counts_differ_from_the_recorded_ones(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workbook = make_workbook(tmp_path / "a.twbx", [LOCATED])
    earlier = import_edition(workbook, tmp_path / "data")
    monkeypatch.setattr(edition, "CHECKED_COUNTS", {NAME: Counts(2, 4, 1)})

    with pytest.raises(ImportStopped, match="counts recorded"):
        import_edition(workbook, tmp_path / "data")

    assert not earlier.export.exists()


def test_stops_when_the_crash_data_is_not_in_the_workbook(tmp_path: Path) -> None:
    workbook = make_workbook(tmp_path / "a.twbx", [LOCATED], crash_file="Data/crashes.hyper")

    with pytest.raises(ImportStopped, match="Data/crashes.hyper"):
        import_edition(workbook, tmp_path / "data")


def test_stops_when_the_crash_data_cannot_be_read(tmp_path: Path) -> None:
    workbook = tmp_path / "a.twbx"
    with zipfile.ZipFile(workbook, "w") as archive:
        archive.writestr(CRASH_FILE, b"not a data file")

    with pytest.raises(ImportStopped, match="couldn't be read"):
        import_edition(workbook, tmp_path / "data")


def test_stops_when_the_download_is_not_a_workbook(tmp_path: Path) -> None:
    page = tmp_path / "a.twbx"
    page.write_text("<html>Not found</html>")

    with pytest.raises(ImportStopped, match="isn't a Tableau workbook"):
        import_edition(page, tmp_path / "data")


def test_the_command_says_when_an_edition_has_not_been_checked(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    workbook = make_workbook(tmp_path / "a.twbx", [LOCATED])
    monkeypatch.setenv("CRASH_MAP_DATA", str(tmp_path / "data"))
    monkeypatch.setattr(sys, "argv", ["import-crashes", "--workbook", str(workbook)])

    cli.main()

    assert "1 rows, 3 crashes, 1 rows located (100.0%)" in capsys.readouterr().out
    record = json.loads((tmp_path / "data" / "editions" / NAME / "edition.json").read_text())
    assert record["counts"] == {"rows": 1, "crashes": 3, "located_rows": 1}


@contextmanager
def serve(monkeypatch: pytest.MonkeyPatch, body: bytes, length: int) -> Iterator[None]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(200)
            self.send_header("Content-Length", str(length))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            pass

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        monkeypatch.setattr(cli, "WORKBOOK_URL", f"http://127.0.0.1:{server.server_port}/")
        Thread(target=server.serve_forever, daemon=True).start()
        yield
        server.shutdown()


@pytest.mark.parametrize(
    ("missing", "message"), [(0, "isn't a Tableau workbook"), (5, "cut short at 7 of 12 bytes")]
)
def test_the_command_says_what_was_wrong_with_the_download(
    missing: int, message: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("CRASH_MAP_DATA", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["import-crashes"])

    with (
        serve(monkeypatch, b"not a zip!!!"[: 12 - missing], length=12),
        pytest.raises(SystemExit, match=message),
    ):
        cli.main()


def test_the_command_says_when_it_cannot_download(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("CRASH_MAP_DATA", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["import-crashes"])
    monkeypatch.setattr(cli, "WORKBOOK_URL", "http://127.0.0.1:1/")

    with pytest.raises(SystemExit, match="Couldn't download"):
        cli.main()


def test_the_command_says_when_the_workbook_path_is_wrong(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(sys, "argv", ["import-crashes", "--workbook", "nowhere.twbx"])

    with pytest.raises(SystemExit):
        cli.main()

    assert "no such file: nowhere.twbx" in capsys.readouterr().err
