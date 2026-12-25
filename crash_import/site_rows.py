"""Counts and groups the crash table for the site's filters."""

import csv
import gzip
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

from crash_import.crash_table import COLUMNS, Counts
from crash_import.errors import ImportStopped

MONTH = {
    name: index
    for index, name in enumerate(
        [
            "JANUARY",
            "FEBRUARY",
            "MARCH",
            "APRIL",
            "MAY",
            "JUNE",
            "JULY",
            "AUGUST",
            "SEPTEMBER",
            "OCTOBER",
            "NOVEMBER",
            "DECEMBER",
        ]
    )
}
TIME = {f"{hour:02}:00-{hour + 2:02}:59": hour // 6 for hour in range(0, 24, 3)}
TYPE = {
    "REAR END": 0,
    "SINGLE VEHICLE": 1,
    "SIDE IMPACT": 2,
    "SIDE SWIPE - SAME DIRECTION": 3,
    "SIDE SWIPE - OPPOSITE DIRECTION": 3,
    "HEAD ON": 4,
    "REAR TO REAR": 5,
    "MULTIPLE IMPACTS": 5,
    "OVERTAKING": 5,
    "UNDETERMINED": 6,
    "CONFLICTED": 6,
}
SEVERITY = {"PROPERTY DAMAGE ONLY": 0, "CASUALTY CRASH": 1}
INVOLVED = ("PEDESTRIAN_FLAG", "CYCLIST_FLAG", "MOTORCYCLE_FLAG", "HEAVY_VEH_FLAG", "ANIMAL_FLAG")
REGIONS = ("Lower Mainland", "Vancouver Island", "Southern Interior", "North Central")
FLAGS = {value: bit for bit, value in enumerate(("N", "Y"))}
CASUALTY_BIT = 1 << 8
PARKING_BIT = 1 << 14
MONTH_SHIFT = 16
COORDINATE_SCALE = 1_000_000

type Location = tuple[int, int]
# Keys store the filter code in the low 16 bits and the month above it.
type Groups = dict[Location, Counter[int]]
type Names = dict[Location, tuple[str, Counter[str]]]


@dataclass
class SiteRows:
    counts: Counts
    groups: Groups
    names: Names
    located: int
    default_by_year: Counter[int]
    casualty: int
    coverage: list[dict[str, int | str]]


def read_site_rows(path: Path, years: list[int]) -> SiteRows:
    groups: Groups = defaultdict(Counter)
    names: Names = {}
    coordinates: dict[Location, tuple[float, float]] = {}
    rows = crashes = located_rows = located = casualty = 0
    default_by_year: Counter[int] = Counter()
    region_located: Counter[str] = Counter()
    region_crashes: Counter[str] = Counter()

    with gzip.open(path, "rt", encoding="utf-8", newline="") as file:
        table = csv.DictReader(file, strict=True)
        header = table.fieldnames or []
        if len(header) != len(COLUMNS) or set(header) != COLUMNS.keys():
            raise ImportStopped(f"{path} doesn't have the expected crash table columns.")
        for row in table:
            rows += 1
            if None in row or None in row.values():
                raise ImportStopped(f"{path}: row {rows} doesn't match the header.")
            year = _whole_number(row, "DATE_OF_LOSS_YEAR")
            if year not in years:
                raise ImportStopped(f"Unexpected DATE_OF_LOSS_YEAR: {year}")
            count = _whole_number(row, "TOTAL_CRASHES")
            region = row["REGION"]
            if region not in _REGION_VALUES:
                raise ImportStopped(f"Unexpected REGION: {region!r}")
            municipality = row["MUNICIPALITY_NAME"]
            if not municipality.strip():
                raise ImportStopped(f"Unexpected MUNICIPALITY_NAME: {row['MUNICIPALITY_NAME']!r}")

            month = _value(row, "MONTH_OF_YEAR", MONTH)
            time = _value(row, "TIME_CATEGORY", TIME)
            type_ = _value(row, "DERIVED_CRASH_CONFIGURATION", TYPE)
            severity = _value(row, "CRASH_SEVERITY", SEVERITY)
            parking_lot = _value(row, "PARKING_LOT_FLAG", FLAGS)
            parked_vehicle = _value(row, "PARKED_VEHICLE_FLAG", FLAGS)
            parking = parking_lot | parked_vehicle
            involved = sum(_value(row, flag, FLAGS) << bit for bit, flag in enumerate(INVOLVED))
            _value(row, "INTERSECTION_CRASH", FLAGS)
            _value(row, "MID_BLOCK_CRASH", FLAGS)

            crashes += count
            if not parking:
                region_crashes[region] += count
            if not row["LONGITUDE"] and not row["LATITUDE"]:
                continue
            location = _location(row, coordinates)
            if location not in names:
                names[location] = (municipality, Counter())
            earlier, descriptions = names[location]
            if earlier != municipality:
                raise ImportStopped(
                    f"Location {location} has two Municipalities: {earlier!r} and {municipality!r}."
                )
            descriptions[row["ROAD_LOCATION_DESCRIPTION"]] += count
            located_rows += 1
            located += count
            if not parking:
                region_located[region] += count
                default_by_year[year] += count
                casualty += severity * count
            code = (
                (year - years[0])
                | (time << 3)
                | (type_ << 5)
                | (severity * CASUALTY_BIT)
                | (involved << 9)
                | (parking * PARKING_BIT)
                | (month << MONTH_SHIFT)
            )
            groups[location][code] += count

    coverage: list[dict[str, int | str]] = [
        {
            "region": region,
            "located": region_located[region.upper()],
            "crashes": region_crashes[region.upper()],
        }
        for region in REGIONS
    ]
    return SiteRows(
        Counts(rows, crashes, located_rows),
        groups,
        names,
        located,
        default_by_year,
        casualty,
        coverage,
    )


_REGION_VALUES = {region.upper() for region in REGIONS} | {"UNKNOWN"}


def _value(row: dict[str, str], column: str, values: dict[str, int]) -> int:
    try:
        return values[row[column]]
    except KeyError:
        raise ImportStopped(f"Unexpected {column}: {row[column]!r}") from None


def _whole_number(row: dict[str, str], column: str) -> int:
    value = row[column]
    if not value.isascii() or not value.isdecimal() or int(value) == 0:
        raise ImportStopped(f"Unexpected {column}: {value!r}")
    return int(value)


def _location(row: dict[str, str], coordinates: dict[Location, tuple[float, float]]) -> Location:
    lon, lat = row["LONGITUDE"], row["LATITUDE"]
    try:
        longitude, latitude = float(lon), float(lat)
        if not (-180 <= longitude <= 180 and -90 <= latitude <= 90):
            raise ValueError
    except ValueError:
        raise ImportStopped(f"Unexpected LONGITUDE, LATITUDE: {lon!r}, {lat!r}") from None

    point = (longitude, latitude)
    location = (round(longitude * COORDINATE_SCALE), round(latitude * COORDINATE_SCALE))
    earlier = coordinates.setdefault(location, point)
    if earlier != point:
        raise ImportStopped(f"Six decimal places merge Locations {earlier} and {point}.")
    return location
