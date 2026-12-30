"""The rule that decides which Locations get a standout fact, one threshold at a time."""

from collections import Counter

import pytest

from crash_import.crash_table import Counts
from crash_import.site_rows import SiteRows
from crash_import.standout import Standout, build_standout

# Every Crash is overnight and of an "other" type, so only the kinds set here can differ.
PLAIN = 5 << 5
PEDESTRIAN = PLAIN | 1 << 9
CYCLIST = PLAIN | 1 << 10
type Place = dict[int, int]


def facts(*municipalities: list[Place]) -> dict[int, Standout]:
    places = [(name, place) for name, group in enumerate(municipalities) for place in group]
    return build_standout(
        SiteRows(
            counts=Counts(0, 0, 0),
            groups={(i, 0): Counter(place) for i, (_, place) in enumerate(places)},
            names={(i, 0): (f"Town {name}", Counter()) for i, (name, _) in enumerate(places)},
            located=0,
            default_by_year=Counter(),
            casualty=0,
            coverage=[],
        ),
        [(i, 0) for i in range(len(places))],
    )


def place(kind: int, total: int, code: int = PEDESTRIAN) -> Place:
    return {code: kind, PLAIN: total - kind}


@pytest.mark.parametrize(
    ("here", "rest", "found"),
    [
        pytest.param(place(5, 10), place(10, 1000), True, id="enough of everything"),
        pytest.param(place(4, 10), place(1, 1000), False, id="under 5 of the kind"),
        pytest.param(place(9, 9), place(10, 1000), False, id="under 10 crashes"),
        pytest.param(place(5, 10), place(10, 999), False, id="under 1,000 in the rest"),
        pytest.param(place(400, 1000), place(3000, 10000), False, id="1.33 times and 10 points"),
        pytest.param(place(450, 1000), place(3000, 10000), True, id="1.5 times"),
        pytest.param(place(890, 1000), place(7500, 10000), False, id="14 points"),
        pytest.param(place(900, 1000), place(7500, 10000), True, id="15 points"),
        pytest.param(place(6, 20), place(150, 1000), False, id="likely to be chance"),
    ],
)
def test_needs_every_threshold(here: Place, rest: Place, found: bool) -> None:
    assert (0 in facts([here, rest])) is found


def test_allows_for_the_number_of_locations_tested() -> None:
    town = [place(5, 20), place(30, 1000)]
    assert facts(town) == {0: ("pedestrian", 5, 20, 0.03)}
    # The same Location, among many others with nothing unusual.
    assert facts(town, [place(0, 20)] * 100) == {}


def test_keeps_the_fact_with_the_largest_ratio() -> None:
    here = {PEDESTRIAN: 50, CYCLIST: 30, PLAIN: 20}
    rest = {PEDESTRIAN: 100, CYCLIST: 20, PLAIN: 880}
    # Pedestrians are 5 times as common and 40 points higher; cyclists are 15 times and 28 points.
    assert facts([here, rest])[0] == ("cyclist", 30, 100, 0.02)
