"""Names for search and Location details, in the crash file's order."""

import gzip
import json
import re
import tomllib
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

from crash_import.errors import ImportStopped
from crash_import.site_rows import PARKING_BIT, Groups, Location, Names
from crash_import.standout import Standout

MAX_FILE_BYTES = 1_500_000
BLOCK = re.compile(r"(.+) # ([0-9]+) TO ([0-9]+)(?: (odd|even))?")
WORD = re.compile(r"['’]?[^\W_]+(?:['’][^\W_]+)*")
ORDINAL = re.compile(r"[0-9]+(?:ST|ND|RD|TH)")
# McCallum and D'Arcy. Longer openings, as in Kw'alaams, keep a small letter.
PREFIXED = re.compile(r"(MC|D['’])([^\W\d_]{3,})")
# Directions, initials and abbreviations found in ICBC's names.
UPPERCASE = re.compile(
    r"N|NE|E|SE|S|SW|W|NW"
    r"|AC|BC|CFS|CN|CPR|DC|FSR|HOV|II|IR|JL|JN|KLO|KVR|PG|PNG|RR|RW|UBC|WAC|WR"
)


def description(descriptions: Counter[str]) -> str:
    """The one a Location is named by: its most Crashes, then the first alphabetically."""
    return min(descriptions, key=lambda name: (-descriptions[name], name))


def readable(name: str) -> str:
    """ICBC's capitals in the case people write, changing nothing else."""

    def case(match: re.Match[str]) -> str:
        word = match[0]
        if word[0].isdecimal():
            return word.lower() if ORDINAL.fullmatch(word) else word
        if UPPERCASE.fullmatch(word):
            return word
        if prefixed := PREFIXED.fullmatch(word):
            return prefixed[1].capitalize() + prefixed[2].capitalize()
        return word.capitalize()

    readable = WORD.sub(case, name)
    if readable.upper() != name:
        raise ImportStopped(f"Can't change the case of {name!r} without losing information.")
    return readable


_MESSAGES = tomllib.loads((Path(__file__).resolve().parents[1] / "words.toml").read_text("utf-8"))[
    "location_names"
]
_WORDS: dict[str, str] = {key: value for key, value in _MESSAGES.items() if key != "features"}
_FEATURES: dict[str, str] = {
    key.replace("_", " ").upper(): phrase for key, phrase in _MESSAGES["features"].items()
}
_COMPASS = r"(?:N|E|S|W|NE|SE|SW|NW)"
_RAMP = re.compile(r"(.+) (?:(offramp|off-ramp|ofrp|offrp)|onramp|on-ramp|onrp|ramp)", re.I)
_NUMBERED = re.compile(r"^Highways? \d+[A-D]?\b(?!.*(?:Connector|Frontage|Overpass|Bridge))")
_STRUCTURE = re.compile(
    r"\b(?:Bridge|Overpass|Underpass|Flyover|Viaduct|Tunnel|Exchange|Station|Causeway)$"
)
_MINOR = re.compile(r"\b(?:Service Rd|Frontage Rd|Connector|Access|Access Rd|Trail|Greenway|Lane)$")
_EXPAND = {
    "Conn": "Connector",
    "Pky": "Pkwy",
    "Frtg": "Frontage Rd",
    "Divers": "Diversion",
    "Undrpass": "Underpass",
    "Hts": "Heights",
    "Subdiv": "Subdivision",
}
_ORDINALS = {
    word: f"{i}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(i, 'th') }"
    for i, word in enumerate(
        [
            "First",
            "Second",
            "Third",
            "Fourth",
            "Fifth",
            "Sixth",
            "Seventh",
            "Eighth",
            "Ninth",
            "Tenth",
            "Eleventh",
            "Twelfth",
        ],
        1,
    )
}
_PREFERRED_ORDER = (
    ("Knight St", "SE Marine Dr"),
    ("Highway 1", "264 St", "56 Ave"),
    ("Highway 91", "Nordel Way", "Highway 17"),
)

type Block = tuple[int, int, str]


@dataclass(frozen=True)
class LocationName:
    text: str
    streets: tuple[str, ...]
    block: Block | None
    omitted_streets: tuple[str, ...] = ()


@dataclass
class _Streets:
    listed: tuple[str, ...]
    # Each street in the name can represent more than one listed street.
    sources: dict[str, list[str]]
    off_ramps: set[str]
    feature: str


def build_location_names(
    names: Names, groups: Groups, ordered: list[Location]
) -> dict[Location, LocationName]:
    """Name each Location, using Default view Crash counts to order streets and break ties."""
    if len(names) != len(ordered) or any(location not in names for location in ordered):
        raise ImportStopped("Names and crash file have different Locations.")

    result: dict[Location, LocationName] = {}
    intersections: dict[Location, _Streets] = {}
    weights: dict[str, Counter[str]] = defaultdict(Counter)
    counts: dict[Location, int] = {}
    for location in ordered:
        town, descriptions = names[location]
        chosen = description(descriptions)
        if match := BLOCK.fullmatch(chosen):
            street = readable(match[1])
            first, last = int(match[2]), int(match[3])
            result[location] = LocationName(
                _block_name(first, last, _street(street, address=True)),
                (street,),
                (first, last, match[4] or "all"),
            )
            continue
        parts = chosen.split(" & ")
        # At the 255-character limit ICBC can leave only part of the last street.
        if len(chosen) >= 254 and len(parts) > 1:
            parts.pop()
        if any(not part.strip() for part in parts):
            raise ImportStopped(f"Location {location} has an empty street name: {chosen!r}.")
        intersection = _streets(tuple(map(readable, parts)))
        intersections[location] = intersection
        count = counts[location] = sum(
            count for code, count in groups[location].items() if not code & PARKING_BIT
        )
        for street in {_street_key(street) for street in intersection.sources}:
            weights[town][street] += count

    ranked: dict[Location, list[str]] = {}
    shared: dict[tuple[str, str], list[Location]] = defaultdict(list)
    for location, intersection in intersections.items():
        town = names[location][0]
        streets = ranked[location] = _rank(intersection, weights[town])
        name = result[location] = _name(intersection, streets[:2])
        shared[town, name.text].append(location)
    for locations in shared.values():
        if len(locations) < 2:
            continue
        # Stable ties go to the first Location in the crash file.
        for location in sorted(locations, key=counts.__getitem__, reverse=True)[1:]:
            if len(ranked[location]) > 2:
                result[location] = _name(intersections[location], ranked[location][:3])
    return {location: result[location] for location in ordered}


def _block_name(first: int, last: int, street: str) -> str:
    template = "block_single" if first == last else "block_range"
    return _WORDS[template].format(first=first, last=last, street=street)


def _street(street: str, *, address: bool = False) -> str:
    """Normalize a street in a Location name. Addresses keep their highway direction."""
    direction = ""
    if leading := re.match(rf"^({_COMPASS}) (?=Hwy \d|Trans-Canada Hwy\b)", street):
        direction = leading[1]
        street = street[leading.end() :]
    street = re.sub(r"^Trans-Canada Hwy\b", "Hwy 1", street)
    street = re.sub(r"^(?:[A-Z][\w-]+ )+Hwy (?=\d)", "Hwy ", street)
    highway = re.fullmatch(rf"Hwy (\d+[A-D]?(?: And \d+[A-D]?)?)(?: ({_COMPASS}))?", street)
    if highway:
        first, _, second = highway[1].partition(" And ")
        name = (
            _WORDS["highways"].format(first=first, second=second)
            if second
            else _WORDS["highway"].format(number=first)
        )
        direction = highway[2] or direction
        return f"{name} {direction}" if address and direction else name
    if highway_prefix := re.match(r"^Hwy (\d+[A-D]?)\b", street):
        name = _WORDS["highway"].format(number=highway_prefix[1])
        if direction:
            name += f" {direction}"
        return name + _expand(street[highway_prefix.end() :])
    return _expand(street)


def _expand(street: str) -> str:
    return re.sub(r"\b\w+\b", lambda match: _EXPAND.get(match[0], match[0]), street)


def _street_key(street: str) -> str:
    bare = re.sub(rf"^{_COMPASS} (?=.)| {_COMPASS}$", "", street)
    return re.sub(r"^[A-Za-z]+\b", lambda match: _ORDINALS.get(match[0], match[0]), bare)


def _streets(listed: tuple[str, ...]) -> _Streets:
    feature = ""
    on_the_ground: set[str] = set()
    ramps: dict[str, list[tuple[str, bool]]] = defaultdict(list)
    sources: dict[str, list[str]] = defaultdict(list)
    for original in listed:
        if original.upper() in _FEATURES:
            feature = feature or _FEATURES[original.upper()]
        elif ramp := _RAMP.fullmatch(original):
            ramps[_street(ramp[1])].append((original, bool(ramp[2])))
        else:
            street = _street(original)
            on_the_ground.add(street)
            sources[street].append(original)
    off_ramps = set()
    for street, parts in ramps.items():
        if street in on_the_ground and any(off for _, off in parts):
            off_ramps.add(street)
        sources[street].extend(original for original, _ in parts)

    counts = Counter(map(_street_key, sources))
    merged: dict[str, list[str]] = defaultdict(list)
    merged_off_ramps = set()
    for street, originals in sources.items():
        bare = _street_key(street)
        key = bare if counts[bare] > 1 else street
        merged[key].extend(originals)
        if street in off_ramps:
            merged_off_ramps.add(key)

    for highway, usual in (("Highway 7", "Lougheed Hwy"), ("Highway 7B", "Mary Hill Bypass")):
        if highway in merged and usual in merged:
            merged[usual].extend(merged.pop(highway))
    if "Highway 1A" in merged and len(merged) > 2:
        del merged["Highway 1A"]
    for street in tuple(merged):
        if _STRUCTURE.search(street) and any(
            other != street and street.startswith(other.removesuffix(" Ave") + " ")
            for other in merged
        ):
            del merged[street]
    return _Streets(
        listed, merged, merged_off_ramps, feature or (_FEATURES["RAMP"] if ramps else "")
    )


def _rank(intersection: _Streets, weight: Counter[str]) -> list[str]:
    at_highway = any(_NUMBERED.match(street) for street in intersection.sources)

    def rank(street: str) -> tuple[int, bool, int, str]:
        if _NUMBERED.match(street):
            kind = 0
        elif _MINOR.search(street):
            kind = 3
        elif _STRUCTURE.search(street):
            kind = 2
        else:
            kind = 1
        return (
            kind,
            not (at_highway and street in intersection.off_ramps),
            -weight[_street_key(street)],
            street,
        )

    streets = sorted(intersection.sources, key=rank)
    for preferred in _PREFERRED_ORDER:
        if set(preferred) <= intersection.sources.keys():
            return [*preferred, *(street for street in streets if street not in preferred)]
    return streets


def _name(intersection: _Streets, shown: list[str]) -> LocationName:
    feature = intersection.feature
    if not shown:
        text = feature[:1].upper() + feature[1:]
    elif len(shown) == 1:
        text = _WORDS["at"].format(first=shown[0], second=feature) if feature else shown[0]
    elif _NUMBERED.match(shown[0]):
        rest = (
            _WORDS["and"].format(first=shown[1], second=shown[2]) if len(shown) == 3 else shown[1]
        )
        text = _WORDS["at"].format(first=shown[0], second=rest)
    elif len(shown) == 3:
        text = _WORDS["and_three"].format(first=shown[0], second=shown[1], third=shown[2])
    else:
        text = _WORDS["and"].format(first=shown[0], second=shown[1])

    represented = {raw for street in shown for raw in intersection.sources[street]}
    omitted = tuple(
        raw
        for raw in intersection.listed
        if raw not in represented and raw.upper() not in _FEATURES
    )
    return LocationName(text, intersection.listed, None, omitted)


def write_names(
    path: Path,
    names: Names,
    location_names: dict[Location, LocationName],
    standout: dict[int, Standout],
) -> None:
    streets: dict[str, int] = {}
    municipalities: dict[str, int] = {}
    kinds: list[str] = []
    street_ids: list[list[int]] = []
    blocks: list[Block | None] = []
    municipality_ids: list[int] = []
    texts: list[str | None] = []
    omitted_ids: list[list[int] | None] = []
    for location, name in location_names.items():
        municipality = names[location][0]
        kind = "block" if name.block else "intersection" if len(name.streets) > 1 else "named"
        kinds.append(kind)
        street_ids.append([streets.setdefault(street, len(streets)) for street in name.streets])
        blocks.append(name.block)
        municipality_ids.append(municipalities.setdefault(municipality, len(municipalities)))
        default_text = name.streets[0]
        if name.block:
            default_text = _block_name(name.block[0], name.block[1], default_text)
        texts.append(name.text if name.text != default_text else None)
        omitted_ids.append([streets[street] for street in name.omitted_streets] or None)

    aliases = {}
    for street, id_ in streets.items():
        ramp = _RAMP.fullmatch(street)
        alias = _street(ramp[1] if ramp else street)
        if alias != street:
            aliases[id_] = alias

    payload = {
        "streets": list(streets),
        "municipalities": [readable(name) for name in municipalities],
        "kind": kinds,
        "streetIds": street_ids,
        "block": blocks,
        "municipalityId": municipality_ids,
        "locationName": texts,
        "omittedStreetIds": omitted_ids,
        "streetAliases": aliases,
        "standout": standout,
    }
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressed = gzip.compress(raw, mtime=0)
    if len(compressed) > MAX_FILE_BYTES:
        raise ImportStopped(
            f"{path.name} is {len(compressed):,} bytes, over the {MAX_FILE_BYTES:,}-byte limit."
        )
    path.write_bytes(compressed)
