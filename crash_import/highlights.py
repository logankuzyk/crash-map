"""The Highlights listed under "Start here", checked against the Edition being built.

Logan approves the words, which are in words.toml. HIGHLIGHTS below says what each one counts
and where it goes.
"""

import tomllib
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path

from crash_import.errors import ImportStopped
from crash_import.site_names import description
from crash_import.site_rows import COORDINATE_SCALE, PARKING_BIT, Location, SiteRows

# In the order the crash file packs them, with the ids in site/src/filters.ts.
TIMES = ("overnight", "morning", "afternoon", "evening")
TYPES = ("rear-end", "single-vehicle", "side-impact", "sideswipe", "head-on", "other", "unclear")
INVOLVED = ("pedestrian", "cyclist", "motorcycle", "heavy-vehicle", "animal")

_WORDS_FILE = Path(__file__).resolve().parents[1] / "words.toml"
_WORDS = tomllib.loads(_WORDS_FILE.read_text(encoding="utf-8"))["highlights"]
NOTE: str = _WORDS["note"]


@dataclass(frozen=True)
class Filters:
    """What a Highlight narrows the default view by. Nothing chosen counts everything."""

    involved: tuple[str, ...] = ()
    times: tuple[str, ...] = ()
    types: tuple[str, ...] = ()


@dataclass(frozen=True)
class Spot:
    """A Location claimed to have the most Crashes, in a Municipality or anywhere."""

    latitude: int
    longitude: int
    within: str | None = None


@dataclass(frozen=True)
class Area:
    """All of BC, or one Municipality as ICBC writes it."""

    name: str
    municipality: str | None = None


@dataclass(frozen=True)
class Highlight:
    """One finding. `title` and `line` can use {crashes}, {whole} and {percent}."""

    id: str
    title: str
    line: str
    filters: Filters
    target: Spot | Area
    # What `filters` counts a share of, and whether the words claim it is most of it.
    whole: Filters | None = None
    over_half: bool = False


def _said(id: str) -> tuple[str, str, str]:
    return id, _WORDS[id]["title"], _WORDS[id]["line"]


HIGHLIGHTS = (
    Highlight(
        *_said("most-crashes-vancouver"),
        filters=Filters(),
        target=Spot(49_211_079, -123_077_129, within="VANCOUVER"),
    ),
    Highlight(
        *_said("most-crashes-bc"),
        filters=Filters(),
        target=Spot(49_101_569, -122_492_803),
    ),
    Highlight(
        *_said("most-pedestrian-crashes"),
        filters=Filters(involved=("pedestrian",)),
        target=Spot(49_281_347, -123_099_687),
    ),
    Highlight(
        *_said("cyclist-crashes"),
        filters=Filters(involved=("cyclist",)),
        target=Area("Vancouver", municipality="VANCOUVER"),
    ),
    Highlight(
        *_said("animal-crashes-at-night"),
        filters=Filters(involved=("animal",), times=("evening", "overnight")),
        target=Area("BC"),
        whole=Filters(involved=("animal",)),
        over_half=True,
    ),
    Highlight(
        *_said("overnight-single-vehicle"),
        filters=Filters(times=("overnight",), types=("single-vehicle",)),
        target=Area("BC"),
        whole=Filters(times=("overnight",)),
    ),
)


def build_highlights(highlights: tuple[Highlight, ...], rows: SiteRows) -> list[dict[str, object]]:
    """Fill in each Highlight's numbers, or stop with every claim that is no longer true."""
    built: list[dict[str, object]] = []
    false: list[str] = []
    for highlight in highlights:
        counts = _count(rows, highlight.filters)
        whole = _count(rows, highlight.whole).total() if highlight.whole else 0
        target = highlight.target
        problem = None
        shown: dict[str, object] = {}
        if isinstance(target, Spot):
            location = (target.longitude, target.latitude)
            crashes = counts[location]
            others = [
                other
                for other in _within(rows, target.within)
                if other != location and counts[other] >= crashes
            ]
            if others:
                leader = min(others, key=lambda other: (-counts[other], other))
                problem = (
                    f"{_named(rows, leader)}: {counts[leader]:,} crashes, "
                    f"against {crashes:,} at the Location in the words."
                )
            shown = {
                "kind": "location",
                "latitude": target.latitude,
                "longitude": target.longitude,
            }
        else:
            crashes = counts.total()
            locations = _within(rows, target.municipality)
            if not locations:
                problem = f"There are no Locations in {target.municipality or 'BC'}."
            else:
                longitudes, latitudes = zip(*locations, strict=True)
                bounds = [min(longitudes), min(latitudes), max(longitudes), max(latitudes)]
                shown = {"kind": "area", "name": target.name, "bounds": bounds}

        percent = round(100 * crashes / whole) if whole else 0
        if not counts.total():
            problem = "It counts 0 crashes."
        elif highlight.over_half and 2 * crashes <= whole:
            problem = (
                f"The share is {crashes:,} of {whole:,} crashes, {crashes / whole:.1%}, "
                "which isn't over half."
            )

        numbers = {"crashes": f"{crashes:,}"}
        if highlight.whole:
            numbers |= {"whole": f"{whole:,}", "percent": str(percent)}
        try:
            title = highlight.title.format(**numbers)
            line = highlight.line.format(**numbers)
        except (KeyError, ValueError, IndexError) as error:
            raise ImportStopped(
                f"Highlight {highlight.id} has a mistyped {{name}} in words.toml: {error}"
            ) from error
        if problem:
            false.append(f'Highlight {highlight.id} ("{title}") is no longer true.\n  {problem}')
        built.append(
            {
                "id": highlight.id,
                "title": title,
                "line": line,
                "filters": {
                    name: list(chosen)
                    for name, chosen in asdict(highlight.filters).items()
                    if chosen
                },
                "target": shown,
            }
        )

    if false:
        raise ImportStopped(
            "\n".join(false) + "\nLogan approves new wording before it is edited in words.toml."
        )
    return built


def _count(rows: SiteRows, filters: Filters) -> Counter[Location]:
    """Crashes at each Location in the default view narrowed by `filters`, as the browser counts."""
    times = {TIMES.index(time) for time in filters.times}
    types = {TYPES.index(type_) for type_ in filters.types}
    involved = sum(1 << INVOLVED.index(flag) for flag in filters.involved)
    return Counter(
        {
            location: sum(
                crashes
                for code, crashes in codes.items()
                if not code & PARKING_BIT
                and (not times or (code >> 3) & 3 in times)
                and (not types or (code >> 5) & 7 in types)
                and (not involved or (code >> 9) & involved)
            )
            for location, codes in rows.groups.items()
        }
    )


def _within(rows: SiteRows, municipality: str | None) -> list[Location]:
    return [
        location
        for location, (name, _) in rows.names.items()
        if municipality is None or name == municipality
    ]


def _named(rows: SiteRows, location: Location) -> str:
    """A Location as ICBC names it, to find it by when writing new words."""
    municipality, descriptions = rows.names[location]
    longitude, latitude = (value / COORDINATE_SCALE for value in location)
    return f"{description(descriptions)}, {municipality} at {latitude:.6f}, {longitude:.6f}"
