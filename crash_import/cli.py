"""`uv run import-crashes`"""

import argparse
import shutil
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

from crash_import.edition import import_edition
from crash_import.errors import ImportStopped
from crash_import.paths import data_dir

# Tableau Public's download address for ICBC's workbook. ICBC doesn't document it.
WORKBOOK_URL = "https://public.tableau.com/workbooks/ICBCReportedCrashes.twb"


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="import-crashes",
        description="Downloads ICBC's reported crashes, keeps a copy, and exports the crash table.",
    )
    parser.add_argument(
        "--workbook", type=Path, help="import this file, such as a kept Edition, instead"
    )
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(prefix="crash-import-") as temp:
            edition = import_edition(args.workbook or _download(Path(temp)), data_dir())
    except ImportStopped as stopped:
        sys.exit(f"Import stopped. {stopped}")

    print(f"Edition:  {edition.folder.name}{'' if edition.is_new else ' (already kept)'}")
    print(f"Counts:   {edition.counts}")
    print(f"Workbook: {edition.workbook}")
    print(f"Export:   {edition.export}")
    if edition.is_checked:
        print("The counts match the ones recorded for this Edition.")
    else:
        print(
            "No counts are recorded for this Edition. Compare them with ICBC's own page, then add "
            "them to CHECKED_COUNTS in crash_import/edition.py."
        )


def _download(folder: Path) -> Path:
    print(f"Downloading {WORKBOOK_URL}")
    workbook = folder / "workbook.twbx"
    try:
        with (
            urllib.request.urlopen(WORKBOOK_URL, timeout=60) as response,
            workbook.open("wb") as file,
        ):
            shutil.copyfileobj(response, file)
    except (urllib.error.URLError, TimeoutError) as error:
        raise ImportStopped(f"Couldn't download the workbook: {error}") from None
    return workbook
