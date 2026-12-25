"""Build the files the site loads from a kept Edition."""

import argparse
import csv
import fcntl
import json
import os
import re
import sys
import tempfile
import zlib
from pathlib import Path

from crash_import.crash_table import Counts
from crash_import.edition import CHECKED_COUNTS, RECORDED_DATES, export_kept_workbook
from crash_import.errors import ImportStopped
from crash_import.paths import data_dir
from crash_import.site_binary import read_totals, write_crashes
from crash_import.site_rows import SiteRows, read_site_rows

EDITION_NAME = re.compile(r"(\d{4})-(\d{4})_(\d{4}-\d{2}-\d{2})")
CRASHES = "crashes.bin.gz"
SUMMARY = "edition.json"

# Published build totals for the 2021–2025 Edition. Check them on every real rebuild.
CHECKED_SITE_TOTALS = {
    "2021-2025_2026-05-26": {
        "crashes": 1_465_435,
        "unlocatedCrashes": 265_496,
        "locations": 137_641,
        "defaultView": (598_393, 194_083, 104_993, 127_694),
        "coverage": [(442_930, 510_705), (71_163, 102_721), (63_609, 121_491), (20_691, 52_146)],
    },
}


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="build-site-data", description="Build the crash map's files from a kept Edition."
    )
    parser.add_argument("--edition", help="kept Edition folder name (default: newest)")
    parser.add_argument("--out", type=Path, help="output folder (default: site in the data folder)")
    args = parser.parse_args()
    root = data_dir()
    try:
        editions = root / "editions"
        if args.edition:
            if Path(args.edition).name != args.edition or args.edition in (".", ".."):
                raise ImportStopped(f"Expected a kept Edition folder name: {args.edition!r}.")
            kept = editions / args.edition
        else:
            candidates = (
                [
                    (match[3], folder.name, folder)
                    for folder in editions.iterdir()
                    if folder.is_dir()
                    if (match := EDITION_NAME.fullmatch(folder.name))
                ]
                if editions.is_dir()
                else []
            )
            if not candidates:
                raise ImportStopped(f"No kept Editions in {editions}.")
            kept = max(candidates)[2]
        out = args.out or root / "site"
        # An explicit output path must not write into a kept Edition.
        if out.resolve().is_relative_to(editions.resolve()):
            raise ImportStopped(f"Choose an output folder outside {editions}.")
        build_site_data(kept, out)
    except (ImportStopped, OSError) as stopped:
        sys.exit(f"Site data build stopped. {stopped}")

    print(f"Edition: {kept.name}")
    for file in (CRASHES, SUMMARY):
        print(f"{out / file} ({(out / file).stat().st_size:,} bytes)")


def build_site_data(kept: Path, out: Path) -> None:
    """Read and check an Edition, then publish both files after the checks pass."""
    if not kept.is_dir():
        raise ImportStopped(f"No kept Edition at {kept}.")
    if out.resolve().is_relative_to(kept.resolve()):
        raise ImportStopped(f"Choose an output folder outside {kept}.")
    name = kept.name
    recorded_date = RECORDED_DATES.get(name)
    if recorded_date is None:
        raise ImportStopped(f"Edition {name} has no recorded date in RECORDED_DATES.")
    match = EDITION_NAME.match(name)
    if match is None:
        raise ImportStopped(f"Can't read the years from Edition {name}.")
    years = list(range(int(match[1]), int(match[2]) + 1))
    if not 1 <= len(years) <= 8:
        raise ImportStopped(f"Edition {name} must cover 1 to 8 years.")

    export = kept / "crashes.csv.gz"
    recorded, sha256 = _read_record(kept, required=export.is_file())
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".build-site-data-", dir=out) as temp:
        stage = Path(temp)
        if not export.is_file():
            export = stage / export.name
            export_kept_workbook(kept, export, sha256)
        try:
            rows = read_site_rows(export, years)
        except (OSError, EOFError, UnicodeError, csv.Error, zlib.error) as error:
            raise ImportStopped(f"Couldn't read {export}: {error}") from error
        for expected in (recorded, CHECKED_COUNTS.get(name)):
            if expected is not None and rows.counts != expected:
                raise ImportStopped(
                    f"Edition {name} doesn't match its recorded counts.\n"
                    f"  Recorded: {expected}\n  Found:    {rows.counts}"
                )

        summary = _summary(name, recorded_date, years, rows)
        write_crashes(stage / CRASHES, rows.groups)
        expected_totals = (rows.located, rows.default_by_year.total(), rows.casualty)
        totals = read_totals(stage / CRASHES)
        if totals != expected_totals:
            raise ImportStopped(
                f"Crash file totals {totals} don't match the rows {expected_totals}."
            )
        (stage / SUMMARY).write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
        if json.loads((stage / SUMMARY).read_text(encoding="utf-8")) != summary:
            raise ImportStopped("The site Edition summary doesn't match the crash table.")
        _publish(stage, out)


def _read_record(kept: Path, *, required: bool) -> tuple[Counts | None, str | None]:
    path = kept / SUMMARY
    if not required and not path.exists():
        return None, None
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
        counts = record["counts"]
        if any(type(count) is not int for count in counts.values()):
            raise ValueError("counts must be integers")
        sha256 = record.get("crash_file_sha256")
        if sha256 is not None and not isinstance(sha256, str):
            raise ValueError("crash_file_sha256 must be a string")
        return Counts(**counts), sha256
    except (OSError, AttributeError, TypeError, ValueError, KeyError) as error:
        raise ImportStopped(
            f"Couldn't read the Edition's recorded counts from {path}: {error}"
        ) from error


def _summary(name: str, recorded_date: str, years: list[int], rows: SiteRows) -> dict[str, object]:
    default = rows.default_by_year.total()
    unlocated = rows.counts.crashes - rows.located
    locations = len(rows.groups)
    checked = CHECKED_SITE_TOTALS.get(name)
    if checked is not None:
        measured = {
            "crashes": rows.counts.crashes,
            "unlocatedCrashes": unlocated,
            "locations": locations,
            "defaultView": (
                default,
                rows.casualty,
                rows.default_by_year[2021],
                rows.default_by_year[2025],
            ),
            "coverage": [(region["located"], region["crashes"]) for region in rows.coverage],
        }
        for field, expected in checked.items():
            if measured[field] != expected:
                raise ImportStopped(
                    f"Edition {name} has unexpected {field}: {measured[field]} "
                    f"(expected {expected})."
                )
    return {
        "edition": name,
        "firstYear": years[0],
        "lastYear": years[-1],
        "years": years,
        "recordedDate": recorded_date,
        "crashes": rows.counts.crashes,
        "unlocatedCrashes": unlocated,
        "locations": locations,
        "defaultView": {
            "crashes": default,
            "casualtyCrashes": rows.casualty,
            "crashesByYear": [rows.default_by_year[year] for year in years],
        },
        "coverage": rows.coverage,
    }


def _publish(stage: Path, out: Path) -> None:
    # Serialize concurrent builds and keep the old binary available if the second rename fails.
    directory = os.open(out, os.O_RDONLY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        binary = out / CRASHES
        backup = stage / "previous.bin.gz"
        had_binary = binary.exists()
        if had_binary:
            os.link(binary, backup, follow_symlinks=False)
        (stage / CRASHES).replace(binary)
        try:
            (stage / SUMMARY).replace(out / SUMMARY)
        except OSError:
            if had_binary:
                backup.replace(binary)
            else:
                binary.unlink()
            raise
    finally:
        os.close(directory)
