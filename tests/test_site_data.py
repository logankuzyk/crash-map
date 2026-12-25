import csv
import gzip
import json
import os
import struct
from pathlib import Path

import pytest

from crash_import.crash_table import COLUMNS
from crash_import.errors import ImportStopped
from crash_import.site_data import build_site_data

NAME = "2024-2025_2026-01-02-invented-streets"
FIXTURE = Path(__file__).resolve().parents[1] / "site" / "fixtures" / "data"
ROWS = [
    {
        "DATE_OF_LOSS_YEAR": 2024 + i % 2,
        "TIME_CATEGORY": (
            "00:00-02:59",
            "03:00-05:59",
            "06:00-08:59",
            "09:00-11:59",
            "12:00-14:59",
            "15:00-17:59",
            "18:00-20:59",
            "21:00-23:59",
        )[i % 8],
        "TOTAL_CRASHES": 3 if i == 0 else 1,
        "CRASH_SEVERITY": "CASUALTY CRASH" if i in (0, 1) else "PROPERTY DAMAGE ONLY",
        "DERIVED_CRASH_CONFIGURATION": (
            "REAR END",
            "SINGLE VEHICLE",
            "SIDE IMPACT",
            "SIDE SWIPE - SAME DIRECTION",
            "SIDE SWIPE - OPPOSITE DIRECTION",
            "HEAD ON",
            "REAR TO REAR",
            "MULTIPLE IMPACTS",
            "OVERTAKING",
            "UNDETERMINED",
            "CONFLICTED",
        )[i % 11],
        "LATITUDE": "" if i in (3, 7, 10) else "49.123452" if i == 2 else "49.123451",
        "LONGITUDE": "" if i in (3, 7, 10) else "-123.234561",
        "ROAD_LOCATION_DESCRIPTION": "Bramble Path & Tern Way" if i == 2 else "Kite Lane",
        "MUNICIPALITY_NAME": "Fern Harbour" if i % 2 else "Juniper Bay",
        "REGION": (
            "LOWER MAINLAND",
            "VANCOUVER ISLAND",
            "SOUTHERN INTERIOR",
            "NORTH CENTRAL",
            "UNKNOWN",
        )[i % 5],
        "PARKING_LOT_FLAG": "Y" if i in (1, 4) else "N",
        "PARKED_VEHICLE_FLAG": "Y" if i in (3, 4, 5) else "N",
        "PEDESTRIAN_FLAG": "Y" if i in (0, 1) else "N",
        "CYCLIST_FLAG": "Y" if i in (0, 2) else "N",
        "MOTORCYCLE_FLAG": "Y" if i == 8 else "N",
        "HEAVY_VEH_FLAG": "Y" if i == 9 else "N",
        "ANIMAL_FLAG": "Y" if i == 10 or i == 13 else "N",
    }
    for i in range(16)
]
ROWS.append(ROWS[0].copy())


def kept_edition(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    from crash_import.edition import RECORDED_DATES

    monkeypatch.setitem(RECORDED_DATES, NAME, "2026-01-02")
    kept = tmp_path / NAME
    kept.mkdir()
    write_export(kept, ROWS)
    (kept / "edition.json").write_text(
        json.dumps({"counts": {"rows": 17, "crashes": 21, "located_rows": 14}})
    )
    return kept


def write_export(kept: Path, rows: list[dict[str, str | int]]) -> None:
    with gzip.open(kept / "crashes.csv.gz", "wt", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(COLUMNS))
        writer.writeheader()
        writer.writerows({"INTERSECTION_CRASH": "N", "MID_BLOCK_CRASH": "N"} | row for row in rows)


def test_builds_the_fixture(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    out = tmp_path / "site"

    build_site_data(kept, out)

    summary = json.loads((out / "edition.json").read_text())
    assert summary == {
        "edition": NAME,
        "firstYear": 2024,
        "lastYear": 2025,
        "years": [2024, 2025],
        "recordedDate": "2026-01-02",
        "crashes": 21,
        "unlocatedCrashes": 3,
        "locations": 2,
        "defaultView": {"crashes": 15, "casualtyCrashes": 6, "crashesByYear": [11, 4]},
        "coverage": [
            {"region": "Lower Mainland", "located": 7, "crashes": 8},
            {"region": "Vancouver Island", "located": 2, "crashes": 2},
            {"region": "Southern Interior", "located": 2, "crashes": 3},
            {"region": "North Central", "located": 2, "crashes": 2},
        ],
    }
    packed = (out / "crashes.bin.gz").read_bytes()
    assert packed[4:8] == bytes(4)  # gzip mtime
    raw = gzip.decompress(packed)
    assert struct.unpack_from("<4sIII", raw) == (b"CRSH", 1, 2, 13)
    assert struct.unpack_from("<iiiiHH", raw, 16) == (
        -123234561,
        -123234561,
        49123451,
        49123452,
        12,
        1,
    )
    codes = struct.unpack_from("<13H", raw, 36)
    counts = struct.unpack_from("<13H", raw, 62)
    assert len(raw) == 88
    assert (1792, 6) in zip(codes[:12], counts[:12], strict=True)
    assert (codes[-1], counts[-1]) == (1096, 1)

    if os.environ.get("REFRESH_SITE_FIXTURE") == "1":
        FIXTURE.mkdir(parents=True, exist_ok=True)
        (FIXTURE / "crashes.bin.gz").write_bytes(packed)
        (FIXTURE / "edition.json").write_bytes((out / "edition.json").read_bytes())
    message = "Refresh with REFRESH_SITE_FIXTURE=1 uv run pytest tests/test_site_data.py -k fixture"
    assert (FIXTURE / "crashes.bin.gz").is_file(), message
    assert raw == gzip.decompress((FIXTURE / "crashes.bin.gz").read_bytes()), message
    assert (out / "edition.json").read_bytes() == (FIXTURE / "edition.json").read_bytes(), message


@pytest.mark.parametrize(
    ("column", "value"),
    [
        ("TIME_CATEGORY", "LATE"),
        ("DERIVED_CRASH_CONFIGURATION", "UNKNOWN"),
        ("CRASH_SEVERITY", "INJURY"),
        ("PARKED_VEHICLE_FLAG", "YES"),
        ("PEDESTRIAN_FLAG", ""),
        ("REGION", "ISLANDS"),
        ("MUNICIPALITY_NAME", ""),
    ],
)
def test_rejects_new_values_even_for_unlocated_crashes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, column: str, value: str
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    out = tmp_path / "site"
    build_site_data(kept, out)
    previous = {file.name: file.read_bytes() for file in out.iterdir()}
    rows = ROWS.copy()
    rows[7] = rows[7] | {column: value}
    write_export(kept, rows)

    with pytest.raises(ImportStopped) as stopped:
        build_site_data(kept, out)

    assert f"{column}: {value!r}" in str(stopped.value)
    assert {file.name: file.read_bytes() for file in out.iterdir()} == previous


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"TOTAL_CRASHES": 4}, "recorded counts"),
        ({"LATITUDE": "49.1234511"}, "merge Locations"),
    ],
)
def test_rejects_changed_counts_or_merged_locations(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, changes: dict[str, str | int], message: str
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    write_export(kept, [ROWS[0] | changes, *ROWS[1:]])

    with pytest.raises(ImportStopped, match=message):
        build_site_data(kept, tmp_path / "site")


def test_group_counts_cannot_overflow(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    write_export(kept, [ROWS[0] | {"TOTAL_CRASHES": 65_535}, ROWS[0]])
    (kept / "edition.json").write_text(
        json.dumps({"counts": {"rows": 2, "crashes": 65_538, "located_rows": 2}})
    )

    with pytest.raises(ImportStopped, match="uint16: 65538"):
        build_site_data(kept, tmp_path / "site")


def test_needs_a_recorded_date(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from crash_import.edition import RECORDED_DATES

    kept = kept_edition(tmp_path, monkeypatch)
    monkeypatch.delitem(RECORDED_DATES, NAME)

    with pytest.raises(ImportStopped, match=f"Edition {NAME} has no recorded date"):
        build_site_data(kept, tmp_path / "site")


def test_builds_from_a_kept_workbook_without_writing_to_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from test_import import make_workbook

    from crash_import.edition import CHECKED_COUNTS
    from crash_import.site_data import CHECKED_SITE_TOTALS

    name = "2021-2025_2026-05-26"
    kept = tmp_path / name
    kept.mkdir()
    rows: list[dict[str, object]] = [
        {**row, "LATITUDE": 49.123451, "LONGITUDE": -123.234561} for row in ROWS[:2]
    ]
    scratch = make_workbook(tmp_path / "source.twbx", rows)
    workbook = kept / "workbook.twbx"
    scratch.rename(workbook)
    monkeypatch.delitem(CHECKED_COUNTS, name)
    monkeypatch.delitem(CHECKED_SITE_TOTALS, name)

    build_site_data(kept, tmp_path / "site")

    assert list(kept.iterdir()) == [workbook]
    summary = json.loads((tmp_path / "site" / "edition.json").read_text())
    assert summary["crashes"] == 4
    assert summary["defaultView"]["crashes"] == 3


def test_command_selects_the_newest_file_date_and_accepts_overrides(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import sys

    from crash_import.edition import RECORDED_DATES
    from crash_import.site_data import main

    editions = tmp_path / "editions"
    editions.mkdir()
    older = "2024-2025_2026-01-02"
    newer = "2023-2025_2026-01-03"
    for name in (older, newer):
        kept_edition(editions, monkeypatch).rename(editions / name)
        monkeypatch.setitem(RECORDED_DATES, name, "2026-01-01")
    monkeypatch.setenv("CRASH_MAP_DATA", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["build-site-data"])

    main()

    default = json.loads((tmp_path / "site" / "edition.json").read_text())
    assert default["edition"] == newer
    assert default["defaultView"]["crashesByYear"] == [0, 11, 4]

    selected = tmp_path / "selected"
    monkeypatch.setattr(
        sys, "argv", ["build-site-data", "--edition", older, "--out", str(selected)]
    )

    main()

    override = json.loads((selected / "edition.json").read_text())
    assert override["edition"] == older
    assert override["defaultView"]["crashesByYear"] == [11, 4]


def test_build_output_is_independent_of_the_crash_table_order(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    first, second = tmp_path / "first", tmp_path / "second"
    build_site_data(kept, first)

    write_export(kept, list(reversed(ROWS)))
    build_site_data(kept, second)

    for name in ("crashes.bin.gz", "edition.json"):
        assert (first / name).read_bytes() == (second / name).read_bytes()
