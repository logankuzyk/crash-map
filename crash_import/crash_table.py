"""The crash table inside ICBC's workbook: the columns the import relies on, and its export."""

import csv
import gzip
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from tableauhyperapi import Connection, HyperException, HyperProcess, TableName, Telemetry

from crash_import.errors import ImportStopped

TABLE = TableName("Extract", "Extract")

# ICBC's own names and types, in the order they are exported.
COLUMNS = {
    "DATE_OF_LOSS_YEAR": "BIG_INT",
    "MONTH_OF_YEAR": "TEXT",
    "DAY_OF_WEEK": "TEXT",
    "TIME_CATEGORY": "TEXT",
    "TOTAL_CRASHES": "BIG_INT",
    "TOTAL_VICTIMS": "BIG_INT",
    "CRASH_SEVERITY": "TEXT",
    "DERIVED_CRASH_CONFIGURATION": "TEXT",
    "LATITUDE": "DOUBLE",
    "LONGITUDE": "DOUBLE",
    "ROAD_LOCATION_DESCRIPTION": "TEXT",
    "STREET_FULL_NAME": "TEXT",
    "CROSS_STREET_FULL_NAME": "TEXT",
    "MUNICIPALITY_NAME": "TEXT",
    "MUNICIPALITY_WITH_BOUNDARY": "TEXT",
    "REGION": "TEXT",
    "INTERSECTION_CRASH": "TEXT",
    "MID_BLOCK_CRASH": "TEXT",
    "PARKING_LOT_FLAG": "TEXT",
    "PARKED_VEHICLE_FLAG": "TEXT",
    "PEDESTRIAN_FLAG": "TEXT",
    "CYCLIST_FLAG": "TEXT",
    "MOTORCYCLE_FLAG": "TEXT",
    "HEAVY_VEH_FLAG": "TEXT",
    "ANIMAL_FLAG": "TEXT",
}


@dataclass(frozen=True)
class Counts:
    rows: int
    crashes: int
    located_rows: int

    def __str__(self) -> str:
        located = self.located_rows / self.rows if self.rows else 0
        return (
            f"{self.rows:,} rows, {self.crashes:,} crashes, "
            f"{self.located_rows:,} rows located ({located:.1%})"
        )


def export_crashes(hyper: Path, csv_gz: Path) -> Counts:
    """Writes the crash table to `csv_gz` and returns its counts, once both agree."""
    with _connect(hyper) as connection:
        _check_columns(connection)
        rows, crashes, located_rows = connection.execute_list_query(
            f'SELECT COUNT(*), COALESCE(SUM("TOTAL_CRASHES"), 0), '
            f'COUNT(CASE WHEN "LATITUDE" IS NOT NULL AND "LONGITUDE" IS NOT NULL THEN 1 END) '
            f"FROM {TABLE}"
        )[0]
        in_table = Counts(int(rows), int(crashes), int(located_rows))

        names = ", ".join(f'"{name}"' for name in COLUMNS)
        with (
            gzip.open(csv_gz, "wt", encoding="utf-8", newline="") as file,
            connection.execute_query(f"SELECT {names} FROM {TABLE}") as result,
        ):
            writer = csv.writer(file, lineterminator="\n")
            writer.writerow(COLUMNS)
            writer.writerows(result)

    exported = count_export(csv_gz)
    if exported != in_table:
        raise ImportStopped(
            f"The export doesn't match ICBC's table.\n  Table:  {in_table}\n  Export: {exported}"
        )
    return exported


def count_export(csv_gz: Path) -> Counts:
    rows = crashes = located_rows = 0
    with gzip.open(csv_gz, "rt", encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            rows += 1
            crashes += int(row["TOTAL_CRASHES"])
            located_rows += bool(row["LATITUDE"] and row["LONGITUDE"])
    return Counts(rows, crashes, located_rows)


@contextmanager
def _connect(hyper: Path) -> Iterator[Connection]:
    with (
        # An empty log_config stops it from leaving hyperd.log in the current folder.
        HyperProcess(
            Telemetry.DO_NOT_SEND_USAGE_DATA_TO_TABLEAU, parameters={"log_config": ""}
        ) as process,
    ):
        try:
            with Connection(process.endpoint, hyper) as connection:
                yield connection
        except HyperException as error:
            raise ImportStopped(
                f"ICBC's data file couldn't be read: {error.main_message}\n"
                "It may be damaged, or need a newer tableauhyperapi. If it is damaged, delete the "
                "kept workbook before importing a good one."
            ) from error


def _check_columns(connection: Connection) -> None:
    if not connection.catalog.has_table(TABLE):
        raise ImportStopped(f"ICBC's data file has no {TABLE} table, so its layout has changed.")
    definition = connection.catalog.get_table_definition(TABLE)
    found = {column.name.unescaped: str(column.type) for column in definition.columns}
    if found == COLUMNS:
        return

    changes = [f"missing: {name}" for name in COLUMNS if name not in found]
    changes += [f"new: {name} ({type_})" for name, type_ in found.items() if name not in COLUMNS]
    changes += [
        f"changed type: {name} was {COLUMNS[name]}, now {type_}"
        for name, type_ in found.items()
        if name in COLUMNS and type_ != COLUMNS[name]
    ]
    raise ImportStopped(
        "ICBC's columns have changed:\n"
        + "\n".join(f"  {change}" for change in changes)
        + "\nCheck what they mean now, then update COLUMNS in crash_import/crash_table.py."
    )
