"""Keeps an untouched copy of each Edition and exports its crash table."""

import hashlib
import json
import os
import re
import shutil
import tempfile
import zipfile
from dataclasses import asdict, dataclass
from pathlib import Path

from crash_import.crash_table import Counts, export_crashes
from crash_import.errors import ImportStopped

CRASH_FILE = re.compile(r"(?:^|/)(\d{4}-\d{4}) public data set\.hyper$")

# What each Edition held when it was first imported and checked by hand.
CHECKED_COUNTS = {
    "2021-2025_2026-05-26": Counts(rows=1_453_136, crashes=1_465_435, located_rows=1_191_168),
}


@dataclass(frozen=True)
class Edition:
    folder: Path
    counts: Counts
    is_new: bool
    """The folder didn't exist before this import."""
    is_checked: bool
    """The counts match the ones recorded in `CHECKED_COUNTS`, rather than being unknown."""

    @property
    def export(self) -> Path:
        return self.folder / "crashes.csv.gz"

    @property
    def workbook(self) -> Path:
        return self.folder / "workbook.twbx"


def import_edition(workbook: Path, data_dir: Path) -> Edition:
    with tempfile.TemporaryDirectory(prefix="crash-import-") as temp:
        hyper = Path(temp) / "crashes.hyper"
        name = _extract_crash_file(workbook, hyper)
        folder = data_dir / "editions" / name
        # Kept before anything can fail on the contents: ICBC replaces the workbook, so this may
        # be the only chance to save the Edition.
        is_new = _keep(workbook, _sha256(hyper), folder)

        partial = folder / "crashes.csv.gz.partial"
        try:
            counts = export_crashes(hyper, partial)
            checked = CHECKED_COUNTS.get(name)
            if checked and counts != checked:
                raise ImportStopped(
                    f"Edition {name} doesn't have the counts recorded for it.\n"
                    f"  Recorded: {checked}\n  Found:    {counts}"
                )
            edition = Edition(folder, counts, is_new, is_checked=checked is not None)
            os.replace(partial, edition.export)
        except ImportStopped as stopped:
            raise ImportStopped(f"{stopped}\nThe workbook is kept in {folder}") from None
        finally:
            partial.unlink(missing_ok=True)

    _update_record(folder, counts=asdict(counts))
    return edition


def _extract_crash_file(workbook: Path, to: Path) -> str:
    """Copies the crash data out of the workbook and returns the Edition's name.

    The name is the years covered and the date ICBC made the data file. The workbook as a whole
    can't tell Editions apart: Tableau rebuilds part of it on every download.
    """
    try:
        with zipfile.ZipFile(workbook) as archive:
            matches = [(i, m) for i in archive.infolist() if (m := CRASH_FILE.search(i.filename))]
            if len(matches) != 1:
                files = "\n".join(f"  {name}" for name in archive.namelist())
                raise ImportStopped(
                    'Expected one "<years> public data set.hyper" in the workbook, '
                    f"found {len(matches)}. It holds:\n{files}"
                )
            info, match = matches[0]
            with archive.open(info) as source, to.open("wb") as target:
                shutil.copyfileobj(source, target)
    except zipfile.BadZipFile:
        raise ImportStopped(
            f"{workbook} isn't a Tableau workbook with its data packed in."
        ) from None
    year, month, day = info.date_time[:3]
    return f"{match[1]}_{year:04}-{month:02}-{day:02}"


def _keep(workbook: Path, crash_file_sha256: str, folder: Path) -> bool:
    record = folder / "edition.json"
    if record.exists():
        if json.loads(record.read_text())["crash_file_sha256"] != crash_file_sha256:
            raise ImportStopped(
                f"{folder} holds a different copy of this Edition, which was left alone. "
                "Compare the two before importing this one."
            )
        return False

    folder.mkdir(parents=True, exist_ok=True)
    kept = folder / "workbook.twbx"
    # In two steps, so an interrupted copy is never taken for a whole one.
    partial = folder / "workbook.twbx.partial"
    shutil.copyfile(workbook, partial)
    os.replace(partial, kept)
    kept.chmod(0o444)
    _update_record(folder, crash_file_sha256=crash_file_sha256, workbook_sha256=_sha256(kept))
    return True


def _update_record(folder: Path, **values: object) -> None:
    record = folder / "edition.json"
    before = json.loads(record.read_text()) if record.exists() else {}
    record.write_text(json.dumps(before | values, indent=2) + "\n")


def _sha256(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()
