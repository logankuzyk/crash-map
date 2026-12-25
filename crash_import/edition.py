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

# When ICBC recorded the data, from its notes for each Edition.
RECORDED_DATES = {"2021-2025_2026-05-26": "2026-03-31"}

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
        is_new = _keep(workbook, hyper, folder)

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
            # One from an earlier import is no more to be trusted than this one.
            (folder / "crashes.csv.gz").unlink(missing_ok=True)
            raise ImportStopped(f"{stopped}\nThe workbook is kept in {folder}") from None
        finally:
            partial.unlink(missing_ok=True)

        record = {"crash_file_sha256": _sha256(hyper), "counts": asdict(counts)}
        (folder / "edition.json").write_text(json.dumps(record, indent=2) + "\n")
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


def _keep(workbook: Path, hyper: Path, folder: Path) -> bool:
    kept = folder / "workbook.twbx"
    if kept.exists():
        kept_hyper = hyper.with_name("kept.hyper")
        _extract_crash_file(kept, kept_hyper)
        if _sha256(kept_hyper) != _sha256(hyper):
            raise ImportStopped(
                f"{folder} holds a different copy of this Edition, which was left alone. "
                "Compare the two before importing this one."
            )
        return False

    folder.mkdir(parents=True, exist_ok=True)
    # In two steps, so an interrupted copy is never taken for a whole one.
    partial = folder / "workbook.twbx.partial"
    shutil.copyfile(workbook, partial)
    os.replace(partial, kept)
    kept.chmod(0o444)
    return True


def _sha256(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def export_kept_workbook(folder: Path, export: Path, expected_sha256: str | None) -> Counts:
    """Export into a scratch folder so the kept Edition stays untouched."""
    workbook = folder / "workbook.twbx"
    if not workbook.is_file():
        raise ImportStopped(f"{folder} has neither crashes.csv.gz nor workbook.twbx.")
    with tempfile.TemporaryDirectory(prefix="crash-import-") as temp:
        hyper = Path(temp) / "crashes.hyper"
        name = _extract_crash_file(workbook, hyper)
        if name != folder.name:
            raise ImportStopped(f"{workbook} holds Edition {name}, expected {folder.name}.")
        if expected_sha256 is not None and _sha256(hyper) != expected_sha256:
            raise ImportStopped(f"{workbook} doesn't match the crash data recorded for {name}.")
        return export_crashes(hyper, export)
