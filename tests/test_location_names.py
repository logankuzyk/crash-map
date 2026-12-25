from collections import Counter

import pytest

from crash_import.site_names import LocationName, build_location_names
from crash_import.site_rows import Location


@pytest.mark.parametrize(
    ("description", "expected"),
    [
        (
            "KNIGHT ST & KNIGHT ST BRIDGE & SE MARINE DR & KNIGHT ST OFFRAMP & "
            "SE MARINE DR ONRAMP & BUS LANE",
            "Knight St and SE Marine Dr",
        ),
        (
            "ALEX FRASER BRIDGE & CLIVEDEN AVE & HWY 91 & CLIVEDEN AVE OFFRAMP & HWY 91 ONRAMP",
            "Highway 91 at Cliveden Ave",
        ),
        (
            "FRASER HWY OFFRAMP & HIGHSTREET ACCESS RD & MT LEHMAN RD & TRANS-CANADA HWY & "
            "MT LEHMAN RD OFFRAMP & TRANS-CANADA HWY ONRAMP",
            "Highway 1 at Mt Lehman Rd",
        ),
        ("56 AVE & 264 ST & TRANS-CANADA HWY", "Highway 1 at 264 St"),
        ("HWY 91 & HWY 17 & NORDEL WAY", "Highway 91 at Nordel Way"),
        ("HWY 97 N & THOMAS RD OFFRAMP", "Highway 97 at Thomas Rd"),
        ("HWY 97 N # 10 TO 20", "10–20 Highway 97 N"),
        ("TRANS-CANADA HWY # 2746 TO 2808", "2746–2808 Highway 1"),
        ("TRANS-CANADA HWY W # 10 TO 10", "10 Highway 1 W"),
        ("E TRANS-CANADA HWY FRTG # 1701 TO 1799", "1701–1799 Highway 1 E Frontage Rd"),
        ("E TRANS-CANADA HWY FRTG & ROBIN RD", "Robin Rd and Highway 1 E Frontage Rd"),
        ("E HWY 6 # 10 TO 20", "10–20 Highway 6 E"),
        ("HWY 6 & E HWY 6", "Highway 6"),
        ("CRANBROOK ST N & HWY 3 AND 95 N", "Highways 3 and 95 at Cranbrook St N"),
        ("HWY 3 AND 95 N # 10 TO 20", "10–20 Highways 3 and 95 N"),
        ("KINGSWAY # 4700 TO 4749", "4700–4749 Kingsway"),
        ("HWY 7 & LOUGHEED HWY & MAIN ST", "Lougheed Hwy and Main St"),
        ("HWY 7B & MARY HILL BYPASS & MAIN ST", "Main St and Mary Hill Bypass"),
        ("HWY 1A & MAIN ST & OAK ST", "Main St and Oak St"),
        ("E 25TH ST & W 25TH ST & LONSDALE AVE", "25th St and Lonsdale Ave"),
        ("MAIN ST & TENTH AVE", "Main St and Tenth Ave"),
        ("MAIN ST & TENTH AVE & 10TH AVE", "10th Ave and Main St"),
        ("120 ST & MALL ACCESS", "120 St at a mall entrance"),
    ],
)
def test_names_a_location(description: str, expected: str) -> None:
    assert name_locations([(description, "TOWN", 1)])[0].text == expected


def test_ranks_king_george_first_when_it_has_more_crashes() -> None:
    names = name_locations(
        [
            ("88 AVE & KING GEORGE BLVD & TURNING LANE", "SURREY", 10),
            ("KING GEORGE BLVD & 100 AVE", "SURREY", 5),
            ("88 AVE & OAK ST", "OTHER TOWN", 20),
        ]
    )
    assert names[0].text == "King George Blvd and 88 Ave"


def test_ranks_by_municipality_and_disambiguates_with_a_third_street() -> None:
    names = name_locations(
        [
            ("MAIN ST & KINGSWAY & E 7TH AVE", "VANCOUVER", 10),
            ("MAIN ST & KINGSWAY & E 8TH AVE", "VANCOUVER", 1),
            ("MAIN ST & KINGSWAY & PARK ACCESS", "VANCOUVER", 1),
            ("MAIN ST & E 9TH AVE", "VANCOUVER", 2),
            ("KINGSWAY & MAIN ST", "OTHER TOWN", 20),
        ]
    )
    assert [name.text for name in names] == [
        "Main St and Kingsway",
        "Main St, Kingsway and E 8th Ave",
        "Main St and Kingsway",
        "Main St and E 9th Ave",
        "Kingsway and Main St",
    ]
    assert names[0].omitted_streets == ("E 7th Ave",)
    assert not names[1].omitted_streets


def test_drops_icbc_cut_off_from_the_location_name() -> None:
    full = "MAIN ST & OAK ST & " + "C" * 230 + " RD"
    cut = (full + " & THOMAS ROAD")[:255]
    names = name_locations([(cut, "TOWN", 2), (full, "TOWN", 3)])
    assert names[0].text == f"{'C' + 'c' * 229} Rd, Main St and Oak St"
    assert names[0].omitted_streets == ()


def name_locations(rows: list[tuple[str, str, int]]) -> list[LocationName]:
    ordered: list[Location] = [(0, i) for i in range(len(rows))]
    return list(
        build_location_names(
            {
                key: (town, Counter({raw: count}))
                for key, (raw, town, count) in zip(ordered, rows, strict=True)
            },
            {key: Counter({0: count}) for key, (_, _, count) in zip(ordered, rows, strict=True)},
            ordered,
        ).values()
    )
