"""The aligned, little-endian arrays in the site's crash file."""

import gzip
import struct
from pathlib import Path

from crash_import.errors import ImportStopped
from crash_import.site_rows import CASUALTY_BIT, PARKING_BIT, Groups, Location

HEADER = struct.Struct("<4sIII")
COORDINATE = struct.Struct("<i")
UINT16 = struct.Struct("<H")
MAGIC = b"CRSH"
VERSION = 1
MAX_FILE_BYTES = 1_900_000
UINT16_MAX = 65_535


def write_crashes(path: Path, groups: Groups, ordered: list[Location]) -> None:
    locations = len(ordered)
    group_count = sum(map(len, groups.values()))
    latitudes_start = HEADER.size + locations * COORDINATE.size
    lengths_start = latitudes_start + locations * COORDINATE.size
    codes_start = lengths_start + locations * UINT16.size
    counts_start = codes_start + group_count * UINT16.size
    raw = bytearray(counts_start + group_count * UINT16.size)
    HEADER.pack_into(raw, 0, MAGIC, VERSION, locations, group_count)
    # Latitude order and separate arrays keep similar values near each other for gzip.
    group_offset = 0
    for i, location in enumerate(ordered):
        longitude, latitude = location
        COORDINATE.pack_into(raw, HEADER.size + i * COORDINATE.size, longitude)
        COORDINATE.pack_into(raw, latitudes_start + i * COORDINATE.size, latitude)
        at_location = groups[location]
        if len(at_location) > UINT16_MAX:
            raise ImportStopped(f"Too many groups at Location {location}: {len(at_location)}.")
        UINT16.pack_into(raw, lengths_start + i * UINT16.size, len(at_location))
        for code, count in sorted(at_location.items()):
            if not 0 < count <= UINT16_MAX:
                raise ImportStopped(
                    f"Group count at Location {location} won't fit a uint16: {count}."
                )
            UINT16.pack_into(raw, codes_start + group_offset, code)
            UINT16.pack_into(raw, counts_start + group_offset, count)
            group_offset += UINT16.size

    compressed = gzip.compress(raw, mtime=0)
    if len(compressed) > MAX_FILE_BYTES:
        raise ImportStopped(
            f"{path.name} is {len(compressed):,} bytes, over the {MAX_FILE_BYTES:,}-byte limit."
        )
    path.write_bytes(compressed)


def read_totals(path: Path) -> tuple[int, int, int]:
    """Recount all Located crashes, the default view and its Casualty crashes."""
    raw = gzip.decompress(path.read_bytes())
    if len(raw) < HEADER.size:
        raise ImportStopped(f"{path.name} has an incomplete header.")
    magic, version, locations, groups = HEADER.unpack_from(raw)
    lengths_start = HEADER.size + locations * 2 * COORDINATE.size
    codes_start = lengths_start + locations * UINT16.size
    counts_start = codes_start + groups * UINT16.size
    if magic != MAGIC or version != VERSION or len(raw) != counts_start + groups * UINT16.size:
        raise ImportStopped(f"{path.name} has an invalid header or length.")
    view = memoryview(raw)
    if sum(n for (n,) in UINT16.iter_unpack(view[lengths_start:codes_start])) != groups:
        raise ImportStopped(f"{path.name} has inconsistent group lengths.")

    codes = UINT16.iter_unpack(view[codes_start:counts_start])
    counts = UINT16.iter_unpack(view[counts_start:])
    located = default = casualty = 0
    for (code,), (count,) in zip(codes, counts, strict=True):
        located += count
        if not code & PARKING_BIT:
            default += count
            if code & CASUALTY_BIT:
                casualty += count
    return located, default, casualty
