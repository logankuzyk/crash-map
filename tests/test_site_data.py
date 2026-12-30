import csv
import gzip
import json
import os
import struct
from dataclasses import replace
from pathlib import Path

import pytest

from crash_import import site_data
from crash_import.crash_table import COLUMNS
from crash_import.errors import ImportStopped
from crash_import.highlights import HIGHLIGHTS as REAL_HIGHLIGHTS
from crash_import.highlights import Area, Filters, Highlight, Spot
from crash_import.site_data import build_site_data

NAME = "2024-2025_2026-01-02-invented-streets"
FIXTURE = Path(__file__).resolve().parents[1] / "site" / "fixtures" / "data"
# Adjacent Blocks on Kite Lane have a gap in house numbers and are about 220 m apart.
PLACES = {
    0: ("49.123451", "KITE LANE & SE 28TH AVE & KITE LANE OFFRAMP & TURNING LANE"),
    1: ("49.123451", "A RD & KITE LANE"),
    2: ("49.123452", "BRAMBLE PATH & TERN WAY"),
    4: ("49.124900", "KITE LANE # 000101 TO 000199 odd"),
    5: ("49.126900", "KITE LANE # 000200 TO 000299"),
    6: ("49.128900", "KITE LANE # 000400 TO 000499 even"),
    8: ("49.130900", "10A RD & W 4TH AVE"),
    9: ("49.132900", "JUNIPER-FERN BRIDGE"),
    11: ("49.134900", "KITE LANE # 000100 TO 000199"),
    12: ("49.136900", "KITE LANE & NO 5 RD"),
    13: ("49.138900", "KITE LANE & MCKENZIE RD"),
    14: ("49.140900", "HUDSON'S WAY"),
    15: ("49.142900", "TERN WAY # 000301 TO 000399"),
}
ROWS = [
    {
        "DATE_OF_LOSS_YEAR": 2024 + i % 2,
        "MONTH_OF_YEAR": ("JANUARY", "DECEMBER", "MARCH")[i % 3],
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
        "LATITUDE": PLACES.get(i, ("", ""))[0],
        "LONGITUDE": "-123.234561" if i in PLACES else "",
        "ROAD_LOCATION_DESCRIPTION": PLACES.get(i, ("", ""))[1],
        "MUNICIPALITY_NAME": "JUNIPER BAY" if i < 11 else "FERN HARBOUR",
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
ROWS.append(ROWS[0] | {"MONTH_OF_YEAR": "FEBRUARY"})


# The real Highlights are about places that aren't in the invented Edition, so it has its own.
# Each is shaped like the real one with the same number.
KITE_LANE = Spot(49_123_451, -123_234_561)
HIGHLIGHTS = (
    Highlight(
        "most-juniper-bay",
        "Most crashes in Juniper Bay",
        "{location}: {crashes} crashes",
        Filters(),
        Spot(49_123_451, -123_234_561, within="JUNIPER BAY"),
    ),
    Highlight(
        "most", "Most crashes anywhere", "{location}: {crashes} crashes", Filters(), KITE_LANE
    ),
    Highlight(
        "most-pedestrian",
        "Most crashes with a pedestrian",
        "{location}: {crashes} crashes",
        Filters(involved=("pedestrian",)),
        KITE_LANE,
    ),
    Highlight(
        "cyclist",
        "Crashes with a cyclist",
        "{crashes} across BC. Start with Juniper Bay.",
        Filters(involved=("cyclist",)),
        Area("Juniper Bay", municipality="JUNIPER BAY"),
    ),
    Highlight(
        "animal-afternoon",
        "Animal crashes in BC, noon to 6 pm",
        "{crashes} of {whole} crashes",
        Filters(involved=("animal",), times=("afternoon",)),
        Area("BC"),
        whole=Filters(involved=("animal",)),
    ),
    Highlight(
        "overnight-rear-end",
        "Overnight rear end crashes in BC",
        "{crashes} of {whole} crashes, midnight to 6 am",
        Filters(times=("overnight",), types=("rear-end",)),
        Area("BC"),
        whole=Filters(times=("overnight",)),
    ),
)


def build(kept: Path, out: Path, highlights: tuple[Highlight, ...] = HIGHLIGHTS) -> None:
    build_site_data(kept, out, highlights)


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
    # The fixture keeps its own note, so rewording the real one doesn't change it.
    note = (
        "Counts only crashes on the map, without parking lots or parked vehicles. "
        "More crashes doesn't mean more dangerous."
    )
    monkeypatch.setattr(site_data, "NOTE", note)
    # Give the small browser fixture an invented comparison without changing its count journeys.
    monkeypatch.setattr(
        site_data, "build_standout", lambda rows, ordered: {0: ("pedestrian", 6, 6, 0.01)}
    )

    build(kept, out)

    summary = json.loads((out / "edition.json").read_text())
    assert summary == {
        "edition": NAME,
        "firstYear": 2024,
        "lastYear": 2025,
        "years": [2024, 2025],
        "recordedDate": "2026-01-02",
        "crashes": 21,
        "unlocatedCrashes": 3,
        "locations": 12,
        "defaultView": {"crashes": 15, "casualtyCrashes": 6, "crashesByYear": [11, 4]},
        "coverage": [
            {"region": "Lower Mainland", "located": 7, "crashes": 8},
            {"region": "Vancouver Island", "located": 2, "crashes": 2},
            {"region": "Southern Interior", "located": 2, "crashes": 3},
            {"region": "North Central", "located": 2, "crashes": 2},
        ],
        "highlights": [
            {
                "id": "most-juniper-bay",
                "title": "Most crashes in Juniper Bay",
                "line": "SE 28th Ave and Kite Lane: 6 crashes",
                "filters": {},
                "target": {"kind": "location", "latitude": 49123451, "longitude": -123234561},
            },
            {
                "id": "most",
                "title": "Most crashes anywhere",
                "line": "SE 28th Ave and Kite Lane: 6 crashes",
                "filters": {},
                "target": {"kind": "location", "latitude": 49123451, "longitude": -123234561},
            },
            {
                "id": "most-pedestrian",
                "title": "Most crashes with a pedestrian",
                "line": "SE 28th Ave and Kite Lane: 6 crashes",
                "filters": {"involved": ["pedestrian"]},
                "target": {"kind": "location", "latitude": 49123451, "longitude": -123234561},
            },
            {
                "id": "cyclist",
                "title": "Crashes with a cyclist",
                "line": "7 across BC. Start with Juniper Bay.",
                "filters": {"involved": ["cyclist"]},
                "target": {
                    "kind": "area",
                    "name": "Juniper Bay",
                    "bounds": [-123234561, 49123451, -123234561, 49132900],
                },
            },
            {
                "id": "animal-afternoon",
                "title": "Animal crashes in BC, noon to 6 pm",
                "line": "1 of 1 crashes",
                "filters": {"involved": ["animal"], "times": ["afternoon"]},
                "target": {
                    "kind": "area",
                    "name": "BC",
                    "bounds": [-123234561, 49123451, -123234561, 49142900],
                },
            },
            {
                "id": "overnight-rear-end",
                "title": "Overnight rear end crashes in BC",
                "line": "6 of 8 crashes, midnight to 6 am",
                "filters": {"times": ["overnight"], "types": ["rear-end"]},
                "target": {
                    "kind": "area",
                    "name": "BC",
                    "bounds": [-123234561, 49123451, -123234561, 49142900],
                },
            },
        ],
        "highlightsNote": note,
    }
    packed = (out / "crashes.bin.gz").read_bytes()
    assert packed[4:8] == bytes(4)  # gzip mtime
    raw = gzip.decompress(packed)
    assert struct.unpack_from("<4sIII", raw) == (b"CRSH", 2, 12, 14)
    assert struct.unpack_from("<2i", raw, 16) == (-123234561, -123234561)
    assert struct.unpack_from("<2i", raw, 64) == (49123451, 49123452)
    assert struct.unpack_from("<12H", raw, 112) == (3, *([1] * 11))
    codes = struct.unpack_from("<14H", raw, 136)
    counts = struct.unpack_from("<14H", raw, 164)
    months = raw[192:]
    assert len(raw) == 206
    assert list(zip(codes[:4], counts[:4], months[:4], strict=True)) == [
        (1792, 3, 0),
        (1792, 3, 1),
        (17185, 1, 11),
        (1096, 1, 2),
    ]

    if os.environ.get("REFRESH_SITE_FIXTURE") == "1":
        FIXTURE.mkdir(parents=True, exist_ok=True)
        (FIXTURE / "crashes.bin.gz").write_bytes(packed)
        (FIXTURE / "edition.json").write_bytes((out / "edition.json").read_bytes())
        (FIXTURE / "names.json.gz").write_bytes((out / "names.json.gz").read_bytes())
    message = "Refresh with REFRESH_SITE_FIXTURE=1 uv run pytest tests/test_site_data.py -k fixture"
    assert (FIXTURE / "crashes.bin.gz").is_file(), message
    assert raw == gzip.decompress((FIXTURE / "crashes.bin.gz").read_bytes()), message
    assert (out / "edition.json").read_bytes() == (FIXTURE / "edition.json").read_bytes(), message
    assert gzip.decompress((out / "names.json.gz").read_bytes()) == gzip.decompress(
        (FIXTURE / "names.json.gz").read_bytes()
    ), message


def test_builds_a_standout_fact_from_default_view_crashes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    plain = ROWS[0] | {
        "PEDESTRIAN_FLAG": "N",
        "CYCLIST_FLAG": "N",
        "CRASH_SEVERITY": "PROPERTY DAMAGE ONLY",
    }
    rest: dict[str, int | str] = plain | {"LATITUDE": "49.150000", "TOTAL_CRASHES": 990}
    write_export(
        kept,
        [
            plain | {"TOTAL_CRASHES": 5},
            plain | {"TOTAL_CRASHES": 5, "PEDESTRIAN_FLAG": "Y"},
            rest,
            rest | {"TOTAL_CRASHES": 10, "PEDESTRIAN_FLAG": "Y"},
            rest | {"TOTAL_CRASHES": 500, "PEDESTRIAN_FLAG": "Y", "PARKED_VEHICLE_FLAG": "Y"},
        ],
    )
    (kept / "edition.json").write_text(
        json.dumps({"counts": {"rows": 5, "crashes": 1510, "located_rows": 5}})
    )

    out = tmp_path / "site"
    build(kept, out, highlights=())

    names = json.loads(gzip.decompress((out / "names.json.gz").read_bytes()))
    assert names["standout"] == {"0": ["pedestrian", 5, 10, 0.01]}


def test_builds_names_in_crash_file_order(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    out = tmp_path / "site"

    build(kept, out)

    packed = (out / "names.json.gz").read_bytes()
    assert packed[4:8] == bytes(4)
    names = json.loads(gzip.decompress(packed))
    assert names["kind"][:3] == ["intersection", "intersection", "block"]
    assert [names["streets"][i] for i in names["streetIds"][0]] == [
        "Kite Lane",
        "SE 28th Ave",
        "Kite Lane Offramp",
        "Turning Lane",
    ]
    assert [names["streets"][i] for i in names["streetIds"][1]] == ["Bramble Path", "Tern Way"]
    assert names["block"][2:5] == [[101, 199, "odd"], [200, 299, "all"], [400, 499, "even"]]
    assert names["kind"][6] == "named"
    assert [names["streets"][i] for i in names["streetIds"][6]] == ["Juniper-Fern Bridge"]
    assert "10A Rd" in names["streets"]
    assert "W 4th Ave" in names["streets"]
    assert "McKenzie Rd" in names["streets"]
    assert "Hudson's Way" in names["streets"]
    assert names["municipalities"][names["municipalityId"][0]] == "Juniper Bay"


def test_names_rank_by_crashes_then_alphabetically(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    out = tmp_path / "site"
    rows = ROWS.copy()
    rows[1] = rows[1] | {"TOTAL_CRASHES": 6}
    write_export(kept, rows)
    (kept / "edition.json").write_text(
        json.dumps({"counts": {"rows": 17, "crashes": 26, "located_rows": 14}})
    )

    build(kept, out)

    with gzip.open(out / "names.json.gz", "rt") as file:
        names = json.load(file)
    assert [names["streets"][i] for i in names["streetIds"][0]] == ["A Rd", "Kite Lane"]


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
        ("MONTH_OF_YEAR", "JAN"),
    ],
)
def test_rejects_new_values_even_for_unlocated_crashes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, column: str, value: str
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    out = tmp_path / "site"
    build(kept, out)
    previous = {file.name: file.read_bytes() for file in out.iterdir()}
    rows = ROWS.copy()
    rows[7] = rows[7] | {column: value}
    write_export(kept, rows)

    with pytest.raises(ImportStopped) as stopped:
        build(kept, out)

    assert f"{column}: {value!r}" in str(stopped.value)
    assert {file.name: file.read_bytes() for file in out.iterdir()} == previous


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"TOTAL_CRASHES": 4}, "recorded counts"),
        ({"MUNICIPALITY_NAME": "FERN HARBOUR"}, "two Municipalities"),
        ({"LATITUDE": "49.1234511"}, "merge Locations"),
    ],
)
def test_rejects_changed_counts_or_merged_locations(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, changes: dict[str, str | int], message: str
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    write_export(kept, [ROWS[0] | changes, *ROWS[1:]])

    with pytest.raises(ImportStopped, match=message):
        build(kept, tmp_path / "site")


def test_group_counts_cannot_overflow(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    write_export(kept, [ROWS[0] | {"TOTAL_CRASHES": 65_535}, ROWS[0]])
    (kept / "edition.json").write_text(
        json.dumps({"counts": {"rows": 2, "crashes": 65_538, "located_rows": 2}})
    )

    with pytest.raises(ImportStopped, match="uint16: 65538"):
        build(kept, tmp_path / "site")


def test_needs_a_recorded_date(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from crash_import.edition import RECORDED_DATES

    kept = kept_edition(tmp_path, monkeypatch)
    monkeypatch.delitem(RECORDED_DATES, NAME)

    with pytest.raises(ImportStopped, match=f"Edition {NAME} has no recorded date"):
        build(kept, tmp_path / "site")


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

    build(kept, tmp_path / "site", highlights=())

    assert list(kept.iterdir()) == [workbook]
    summary = json.loads((tmp_path / "site" / "edition.json").read_text())
    assert summary["crashes"] == 4
    assert summary["defaultView"]["crashes"] == 3


def test_command_selects_the_newest_file_date_and_accepts_overrides(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import sys

    from crash_import.edition import RECORDED_DATES

    monkeypatch.setattr(site_data, "HIGHLIGHTS", HIGHLIGHTS)
    editions = tmp_path / "editions"
    editions.mkdir()
    older = "2024-2025_2026-01-02"
    newer = "2023-2025_2026-01-03"
    for name in (older, newer):
        kept_edition(editions, monkeypatch).rename(editions / name)
        monkeypatch.setitem(RECORDED_DATES, name, "2026-01-01")
    monkeypatch.setenv("CRASH_MAP_DATA", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["build-site-data"])

    site_data.main()

    default = json.loads((tmp_path / "site" / "edition.json").read_text())
    assert default["edition"] == newer
    assert default["defaultView"]["crashesByYear"] == [0, 11, 4]

    selected = tmp_path / "selected"
    monkeypatch.setattr(
        sys, "argv", ["build-site-data", "--edition", older, "--out", str(selected)]
    )

    site_data.main()

    override = json.loads((selected / "edition.json").read_text())
    assert override["edition"] == older
    assert override["defaultView"]["crashesByYear"] == [11, 4]


def test_build_output_is_independent_of_the_crash_table_order(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    first, second = tmp_path / "first", tmp_path / "second"
    build(kept, first)

    write_export(kept, list(reversed(ROWS)))
    build(kept, second)

    for name in ("crashes.bin.gz", "edition.json", "names.json.gz"):
        assert (first / name).read_bytes() == (second / name).read_bytes()


@pytest.mark.parametrize(
    "name",
    [
        "E 28th Ave",
        "SE Marine Dr Offramp",
        "Trans-Canada Hwy",
        "No 5 Rd",
        "McCallum Rd",
        "D'Arcy",
        "BC Parliament Grounds",
        "UBC",
        "Lax Kw'alaams",
        "Hudson's Hope",
        "100 Mile House",
        "Saint John Paul II Way",
        "WAC Bennett Dam Access Rd",
        "François Lake",
    ],
)
def test_puts_names_in_readable_case(name: str) -> None:
    from crash_import.site_names import readable

    assert readable(name.upper()) == name


def stopped_by(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, *changed: dict[str, str | int]
) -> str:
    """Build, add rows that change what is true, and return why the next build stopped."""
    kept = kept_edition(tmp_path, monkeypatch)
    out = tmp_path / "site"
    build(kept, out)
    previous = {file.name: file.read_bytes() for file in out.iterdir()}
    rows = [*ROWS, *changed]
    write_export(kept, rows)
    counts = {
        "rows": len(rows),
        "crashes": sum(int(row["TOTAL_CRASHES"]) for row in rows),
        "located_rows": sum(1 for row in rows if row["LATITUDE"]),
    }
    (kept / "edition.json").write_text(json.dumps({"counts": counts}))

    with pytest.raises(ImportStopped) as stopped:
        build(kept, out)

    assert {file.name: file.read_bytes() for file in out.iterdir()} == previous
    return str(stopped.value)


# A plain Crash at another Location in Fern Harbour, which has no Involved flags.
ELSEWHERE = ROWS[15] | {"ROAD_LOCATION_DESCRIPTION": "ELDER ST & TERN WAY", "LATITUDE": "49.150000"}


@pytest.mark.parametrize("crashes", [6, 7], ids=["tie", "new-leader"])
def test_stops_when_another_location_has_as_many_crashes_or_more(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, crashes: int
) -> None:
    message = stopped_by(tmp_path, monkeypatch, ELSEWHERE | {"TOTAL_CRASHES": crashes})

    assert 'Highlight most ("Most crashes anywhere")' in message
    assert f"ELDER ST & TERN WAY, FERN HARBOUR at 49.150000, -123.234561: {crashes}" in message
    assert "Logan approves new wording" in message
    # Another Municipality's Location says nothing about Juniper Bay.
    assert "most-juniper-bay" not in message
    assert "most-pedestrian" not in message


@pytest.mark.parametrize(
    ("changes", "highlight"),
    [
        ({"MUNICIPALITY_NAME": "JUNIPER BAY"}, "most-juniper-bay"),
        ({"PEDESTRIAN_FLAG": "Y"}, "most-pedestrian"),
    ],
)
def test_reports_every_false_claim_at_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, changes: dict[str, str], highlight: str
) -> None:
    message = stopped_by(tmp_path, monkeypatch, ELSEWHERE | {"TOTAL_CRASHES": 9} | changes)

    assert f"Highlight {highlight} " in message
    assert "Highlight most " in message


def test_names_the_leader_when_the_location_in_the_words_is_gone(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    # ICBC can move a point slightly from one Edition to the next.
    moved = replace(HIGHLIGHTS[1], target=Spot(49_123_459, -123_234_561))

    with pytest.raises(ImportStopped, match="KITE LANE .* at 49.123451, .*: 6 crashes, against 0"):
        build(kept, tmp_path / "site", (moved,))


@pytest.mark.parametrize("highlight", [HIGHLIGHTS[3], HIGHLIGHTS[5]], ids=lambda h: h.id)
def test_stops_when_a_highlight_counts_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, highlight: Highlight
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    # No motorcycle was in a crash in the evening.
    empty = replace(highlight, filters=Filters(involved=("motorcycle",), times=("evening",)))

    with pytest.raises(ImportStopped, match=f"Highlight {highlight.id} .*\n.*counts 0 crashes"):
        build(kept, tmp_path / "site", (empty,))


def test_stops_when_an_area_has_no_locations(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    moved = replace(HIGHLIGHTS[3], target=Area("Elder", municipality="ELDER"))

    with pytest.raises(ImportStopped, match="no Locations in ELDER"):
        build(kept, tmp_path / "site", (moved,))


@pytest.mark.parametrize("highlight", REAL_HIGHLIGHTS, ids=lambda h: h.id)
def test_highlight_words_only_ask_for_values_the_build_supplies(highlight: Highlight) -> None:
    values = {"crashes": "1"}
    if highlight.whole:
        values["whole"] = "1"
    if isinstance(highlight.target, Spot):
        values["location"] = "SE 28th Ave and Kite Lane"
    for words in (highlight.title, highlight.line):
        words.format(**values)


@pytest.mark.parametrize("name", ["crashs", "whole"])
def test_stops_at_a_placeholder_the_highlight_does_not_have(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    kept = kept_edition(tmp_path, monkeypatch)
    mistyped = replace(HIGHLIGHTS[1], line=f"{{{name}}} crashes", whole=None)

    with pytest.raises(ImportStopped, match=f"mistyped .*{name}"):
        build(kept, tmp_path / "site", (mistyped,))
