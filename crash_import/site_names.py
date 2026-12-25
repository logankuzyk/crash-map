"""Names for search and Location details, in the crash file's order."""

import gzip
import json
import re
from collections import Counter
from pathlib import Path

from crash_import.errors import ImportStopped
from crash_import.site_rows import Location, Names

MAX_FILE_BYTES = 1_100_000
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


def write_names(path: Path, names: Names, ordered: list[Location]) -> None:
    if len(names) != len(ordered) or any(location not in names for location in ordered):
        raise ImportStopped("Names and crash file have different Locations.")

    streets: dict[str, int] = {}
    municipalities: dict[str, int] = {}
    kinds: list[str] = []
    street_ids: list[list[int]] = []
    blocks: list[tuple[int, int, str] | None] = []
    municipality_ids: list[int] = []
    for location in ordered:
        municipality, descriptions = names[location]
        chosen = description(descriptions)
        house_numbers = None
        if match := BLOCK.fullmatch(chosen):
            kind = "block"
            at_location = [match[1]]
            house_numbers = (int(match[2]), int(match[3]), match[4] or "all")
        else:
            at_location = chosen.split(" & ")
            kind = "intersection" if len(at_location) > 1 else "named"
        if any(not street.strip() for street in at_location):
            raise ImportStopped(f"Location {location} has an empty street name: {chosen!r}.")
        kinds.append(kind)
        street_ids.append([streets.setdefault(street, len(streets)) for street in at_location])
        blocks.append(house_numbers)
        municipality_ids.append(municipalities.setdefault(municipality, len(municipalities)))

    payload = {
        "streets": [readable(name) for name in streets],
        "municipalities": [readable(name) for name in municipalities],
        "kind": kinds,
        "streetIds": street_ids,
        "block": blocks,
        "municipalityId": municipality_ids,
    }
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressed = gzip.compress(raw, mtime=0)
    if len(compressed) > MAX_FILE_BYTES:
        raise ImportStopped(
            f"{path.name} is {len(compressed):,} bytes, over the {MAX_FILE_BYTES:,}-byte limit."
        )
    path.write_bytes(compressed)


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
