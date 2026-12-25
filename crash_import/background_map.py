"""Builds the PMTiles archive that goes behind the crash map."""

import argparse
import hashlib
import http.client
import json
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from datetime import date
from pathlib import Path

from crash_import.paths import data_dir

BUILD_INDEX = "https://build-metadata.protomaps.dev/builds.json"
BUILD_URL = "https://build.protomaps.com"
USER_AGENT = "crash-map (+https://github.com/logankuzyk/crash-map)"
BOUNDARY = Path(__file__).with_name("bc-boundary.geojson")
SIZE_LIMIT = 512_000_000
MIN_FREE_SPACE = 900_000_000 + 2_500_000_000

URBAN_AREAS = (
    (-123.6, 48.95, -121.2, 49.75),
    (-123.75, 48.3, -123.2, 48.75),
    (-124.2, 48.75, -123.65, 49.3),
    (-119.75, 49.4, -119.05, 50.4),
    (-120.6, 50.55, -120.0, 50.85),
    (-123.0, 53.75, -122.5, 54.05),
    (-125.4, 49.6, -124.8, 50.1),
)


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="build-background-map",
        description="Builds the British Columbia background map from a daily Protomaps build.",
    )
    parser.add_argument(
        "--build", type=_build_date, metavar="YYYYMMDD", help="use this daily build"
    )
    args = parser.parse_args()

    pmtiles = shutil.which("pmtiles")
    if pmtiles is None:
        sys.exit("Background map build stopped. Install pmtiles with brew install pmtiles.")
    try:
        output = data_dir() / "background-map"
        output.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(output).free
        if free < MIN_FREE_SPACE:
            sys.exit(
                f"Background map build stopped. {output} needs {MIN_FREE_SPACE:,} bytes of "
                f"free space, but has {free:,} bytes."
            )
        _build(pmtiles, args.build or _latest_build(), output)
    except subprocess.CalledProcessError as error:
        command = error.cmd
        step = command[1] if command[0] == pmtiles else command[0]
        sys.exit(f"Background map build stopped. {step} failed (exit {error.returncode}).")
    except (OSError, http.client.HTTPException, ValueError) as error:
        sys.exit(f"Background map build stopped. {error}")


def _build_date(value: str) -> str:
    try:
        parsed = date.fromisoformat(value)
        if re.fullmatch(r"[0-9]{8}", value):
            return parsed.strftime("%Y%m%d")
    except ValueError:
        pass
    raise argparse.ArgumentTypeError("expected a date in YYYYMMDD format")


def _latest_build() -> str:
    # Protomaps refuses Python's default User-Agent, so say who is asking.
    request = urllib.request.Request(BUILD_INDEX, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        index = json.load(response)
    if not isinstance(index, list):
        raise ValueError(f"Expected a list of builds at {BUILD_INDEX}.")
    builds = []
    for entry in index:
        key = entry.get("key") if isinstance(entry, dict) else None
        if isinstance(key, str) and re.fullmatch(r"[0-9]{8}\.pmtiles", key):
            builds.append(key.removesuffix(".pmtiles"))
    if not builds:
        raise ValueError(f"No daily builds found at {BUILD_INDEX}.")
    return max(builds)


def _build(pmtiles: str, build: str, output: Path) -> None:
    source = f"{BUILD_URL}/{build}.pmtiles"
    print(f"Building the background map from {source}", flush=True)
    # Keeping the pieces with the output lets the last step rename the archive in place.
    with tempfile.TemporaryDirectory(prefix="build-", dir=output) as temp:
        folder = Path(temp)
        province = folder / "province.pmtiles"
        subprocess.run(
            [pmtiles, "extract", source, str(province), f"--region={BOUNDARY}", "--maxzoom=12"],
            check=True,
        )
        # Extract together because neighbouring areas can share tiles even when their
        # bounds do not overlap. The merge only accepts disjoint tile ranges.
        urban_region = folder / "urban.geojson"
        polygons = [
            [[(west, south), (east, south), (east, north), (west, north), (west, south)]]
            for west, south, east, north in URBAN_AREAS
        ]
        urban_region.write_text(
            json.dumps({"type": "MultiPolygon", "coordinates": polygons}), encoding="utf-8"
        )
        urban = folder / "urban.pmtiles"
        subprocess.run(
            [
                pmtiles,
                "extract",
                source,
                str(urban),
                f"--region={urban_region}",
                "--minzoom=13",
                "--maxzoom=15",
            ],
            check=True,
        )

        archive = folder / "bc.pmtiles"
        subprocess.run([pmtiles, "merge", str(province), str(urban), str(archive)], check=True)
        subprocess.run([pmtiles, "verify", str(archive)], check=True)
        size = archive.stat().st_size
        if size >= SIZE_LIMIT:
            raise ValueError(
                f"The archive is {size:,} bytes. It must be under {SIZE_LIMIT:,} bytes."
            )

        with archive.open("rb") as file:
            sha256 = hashlib.file_digest(file, "sha256").hexdigest()
        record = {"build": build, "size_bytes": size, "sha256": sha256}
        metadata = folder / "background-map.json"
        metadata.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        metadata.replace(output / metadata.name)
        archive.replace(output / archive.name)

    print(f"Background map: {output / archive.name} ({size:,} bytes)")
