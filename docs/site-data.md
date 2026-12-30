# Site data

Run `uv run build-site-data` to build `crashes.bin.gz`, `edition.json` and `names.json.gz` in the shared data folder's `site/` directory. The command uses the kept Edition with the latest date in its name. Use `--edition <folder-name>` to choose an Edition and `--out <folder>` to choose the output folder. If the Edition only has its workbook, the build exports a temporary crash table from it.

## `crashes.bin.gz`

Decompress the gzip member before reading the binary. All numbers are little-endian. The header is 16 bytes.

| Byte offset | Type   | Value                         |
| ----------- | ------ | ----------------------------- |
| 0           | byte×4 | ASCII `CRSH`                  |
| 4           | uint32 | Format version, currently `2` |
| 8           | uint32 | Number of Locations, `L`      |
| 12          | uint32 | Number of groups, `G`         |

The header is followed by six contiguous arrays with no padding. On little-endian hosts, the arrays can be viewed directly with JavaScript's `Int32Array`, `Uint16Array` and `Uint8Array`. On other hosts use little-endian reads, such as `DataView` with its little-endian argument set to `true`.

| Byte offset     | Type   | Length | Values                                  |
| --------------- | ------ | ------ | --------------------------------------- |
| `16`            | int32  | `L`    | Longitudes in millionths of a degree    |
| `16 + 4L`       | int32  | `L`    | Latitudes in millionths of a degree     |
| `16 + 8L`       | uint16 | `L`    | Number of groups at each Location       |
| `16 + 10L`      | uint16 | `G`    | Packed group codes                      |
| `16 + 10L + 2G` | uint16 | `G`    | Crash count for each group              |
| `16 + 10L + 4G` | uint8  | `G`    | Month, 0 for January to 11 for December |

The uncompressed length is `16 + 10L + 5G`. Divide each coordinate by 1,000,000 to get degrees. Locations are sorted by latitude, then longitude. To visit the groups for Location `i`, start at the sum of group lengths of Locations before `i` and take its group length from each group array. Groups within a Location are sorted by code, then month. Counts are sums of `TOTAL_CRASHES`.

A group holds Crashes sharing a Location, month and the following attributes. Bit 0 is the least significant bit.

| Bits | Meaning                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| 0–2  | Year offset from `edition.json`'s `firstYear`                                                                                  |
| 3–4  | Time of day, index into `overnight, morning, afternoon, evening`. These start at 00:00, 06:00, 12:00 and 18:00 respectively    |
| 5–7  | Crash type, index into `rear-end, single-vehicle, side-impact, sideswipe, head-on, other, unclear`. Value 7 is unused          |
| 8    | Set for a Casualty crash                                                                                                       |
| 9–13 | Involved flags in order `pedestrian, cyclist, motorcycle, heavy-vehicle, animal`, one bit per flag. Any combination can be set |
| 14   | Set for a Parking crash, where either `PARKING_LOT_FLAG` or `PARKED_VEHICLE_FLAG` is set                                       |
| 15   | Reserved, always zero                                                                                                          |

The default view sums groups with bit 14 clear. To count Casualty crashes in that view, also require bit 8 to be set. Both ICBC sideswipe configurations map to `sideswipe`. Rear to rear, multiple impacts and overtaking map to `other`. Undetermined and conflicted map to `unclear`.

## `edition.json`

A UTF-8 JSON object describing the same build. Counts are integers. Readers can ignore fields they don't use as the summary grows.

| Field                         | Value                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `edition`                     | Kept Edition's folder name                                                                                     |
| `firstYear`, `lastYear`       | First and last year, inclusive                                                                                 |
| `years`                       | All years in the Edition, in ascending order                                                                   |
| `recordedDate`                | Day ICBC recorded the data, as `YYYY-MM-DD`                                                                    |
| `crashes`                     | All Crashes, including Parking crashes                                                                         |
| `unlocatedCrashes`            | All Unlocated crashes, including Parking crashes                                                               |
| `locations`                   | Number of distinct Locations in the binary                                                                     |
| `defaultView.crashes`         | Located crashes excluding Parking crashes                                                                      |
| `defaultView.casualtyCrashes` | Casualty crashes in the default view                                                                           |
| `defaultView.crashesByYear`   | Default view totals aligned with `years`                                                                       |
| `coverage`                    | Array of objects with `region`, `located` and `crashes`. Divide `located` by `crashes` for a region's Coverage |
| `highlights`                  | The Highlights offered as search suggestions, in order, as below                                               |
| `highlightsNote`              | The small text under that list                                                                                 |

Coverage lists Lower Mainland, Vancouver Island, Southern Interior and North Central in that order. Both counts exclude Parking crashes. Crashes in ICBC's `UNKNOWN` region are omitted from Coverage.

Each Highlight has:

| Field     | Value                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------- |
| `id`      | Stable across Editions and new wording                                                                            |
| `title`   | The finding, ready to show                                                                                        |
| `line`    | The line below it, ready to show                                                                                  |
| `filters` | The fields of `FilterState` in `site/src/filters.ts` that differ from the default: `involved`, `times` or `types` |
| `target`  | Where the map goes. A Location to open with its details, or an area, as below                                     |

A Location target is `{ "kind": "location", "latitude", "longitude" }`, in millionths of a degree as in `crashes.bin.gz`. An area target is `{ "kind": "area", "name", "bounds" }`, where `name` is `BC` or a Municipality and `bounds` is `[west, south, east, north]` around its Locations, in millionths of a degree.

The words, and `highlightsNote`, are in `words.toml`; `crash_import/highlights.py` says what each Highlight counts and where it goes. The build counts Crashes in the Default view narrowed by the Highlight's filters and fills in each Location name from the same rules the map uses. The build stops and leaves the last files in place if another Location ties or overtakes the leader, a Highlight counts zero Crashes, or an area has no Locations. Logan approves new wording before it is edited.

## `names.json.gz`

Decompress the gzip member and read the UTF-8 JSON object. Search, Location details and the list of Locations with the most crashes in view load it when first shown, so on a wide screen it loads with the page. The Location columns align with the positions in `crashes.bin.gz`. IDs are zero-based and local to this file. The compressed size limit is 1.5 MB.

| Field              | Value                                                                                               |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| `streets`          | Distinct street and named Location strings in readable case                                         |
| `municipalities`   | Distinct Municipality strings in readable case                                                      |
| `kind`             | Per Location, `intersection`, `block` or `named`                                                    |
| `streetIds`        | Per Location, IDs into `streets` in ICBC's order                                                    |
| `block`            | Per Location, `[firstHouseNumber, lastHouseNumber, side]` for a Block and `null` otherwise          |
| `municipalityId`   | Per Location, an ID into `municipalities` from ICBC's `MUNICIPALITY_NAME`                           |
| `locationName`     | Per Location, the Location name or `null` when it can be read from the first street and Block range |
| `omittedStreetIds` | Per Location, IDs of listed streets left out of the Location name, or `null`                        |
| `standout`         | Sparse map from a Location index to `[kind, count, total, restShare]`                               |
| `streetAliases`    | Map from a street ID to another spelling search recognizes, such as a ramp's street name            |

Block house numbers are integers and the side is `all`, `odd` or `even`. For a null Location name, use the first street alone or put its Block range before it with the templates in `words.toml`. The site's `locationName()` reads either form.

The build picks the description with the most Crashes, breaking ties alphabetically. The street IDs keep the listed streets, ramps and features, dropping a trailing fragment at ICBC's description length limit. Uppercasing any stored street or Municipality recovers its source spelling.

Location names favour numbered highways and streets with off-ramps there, then use Default view Crash counts for streets within the Municipality. A third street can distinguish Locations with the same name. Search uses the Location name and can return the omitted street that matched. Location details use the Location name alone.

A standout fact compares the share of Crashes of one kind at a Location with the share across the rest of its Municipality. Both counts use the Default view. The tuple gives the kind, count of that kind at the Location, total at the Location, and the rest of the Municipality's share as a fraction rounded to five decimal places. The fact kinds are the five Involved flags, the five Crash types through Head on, the four Times of day, and `casualty`. The site fills the sentence from `words.toml` and uses the Municipality from this same file. Older files without `standout` still load and can show a rank.

The build tests all 15 kinds for each Location with at least 10 Crashes and at least 1,000 in the rest of its Municipality. It applies Benjamini–Hochberg at 1% to the one-sided binomial p-values from all those tests together. A passing fact must also count at least five Crashes and have a share at least 1.5 times as high or 15 percentage points higher. The build keeps the largest ratio, breaking ties in the order above.

## Fixture

`site/fixtures/data/` contains invented Crashes and one supplied standout comparison for browser tests. To refresh it after changing the fixture rows or the file format, run:

```bash
REFRESH_SITE_FIXTURE=1 uv run pytest tests/test_site_data.py -k fixture
```
