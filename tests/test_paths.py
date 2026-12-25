import subprocess
from pathlib import Path

import pytest

from crash_import.paths import data_dir

REPO = Path(__file__).parent.parent


def test_data_sits_outside_the_checkout(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CRASH_MAP_DATA", raising=False)

    assert data_dir().name == "crash-map-data"
    assert not data_dir().is_relative_to(REPO)


def test_data_dir_can_be_chosen(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("CRASH_MAP_DATA", str(tmp_path))

    assert data_dir() == tmp_path.resolve()


@pytest.mark.parametrize("name", ["workbook.twbx", "crashes.csv.gz", "crashes.csv", "a.hyper"])
def test_git_ignores_raw_data(name: str) -> None:
    assert subprocess.run(["git", "check-ignore", "-q", name], cwd=REPO).returncode == 0
