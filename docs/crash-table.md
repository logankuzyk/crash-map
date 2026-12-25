# The crash table

`crashes.csv.gz` is ICBC's table as published: every row, ICBC's own column names and values, UTF-8 with a header row. An empty value means ICBC left it blank. Descriptions are from the workbook's own metadata; example counts are from Edition `2021-2025_2026-05-26`, which has 1,453,136 rows, 1,465,435 Crashes and 1,191,168 rows with a latitude and longitude (82.0%).

| Column                        | Holds                                                                                                                                                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATE_OF_LOSS_YEAR`           | Year                                                                                                                                                                                                                                                                         |
| `MONTH_OF_YEAR`               | `JANUARY` to `DECEMBER`                                                                                                                                                                                                                                                      |
| `DAY_OF_WEEK`                 | `MONDAY` to `SUNDAY`                                                                                                                                                                                                                                                         |
| `TIME_CATEGORY`               | Three-hour slot, `00:00-02:59` to `21:00-23:59`                                                                                                                                                                                                                              |
| `TOTAL_CRASHES`               | Crashes the row stands for, 1 to 11. Add this up; don't count rows.                                                                                                                                                                                                          |
| `TOTAL_VICTIMS`               | People injured or killed                                                                                                                                                                                                                                                     |
| `CRASH_SEVERITY`              | `CASUALTY CRASH` or `PROPERTY DAMAGE ONLY`                                                                                                                                                                                                                                   |
| `DERIVED_CRASH_CONFIGURATION` | How the vehicles hit, from claim reports: `SINGLE VEHICLE`, `REAR END`, `SIDE IMPACT`, `SIDE SWIPE - SAME DIRECTION`, `SIDE SWIPE - OPPOSITE DIRECTION`, `REAR TO REAR`, `HEAD ON`, `MULTIPLE IMPACTS`, `OVERTAKING`, `UNDETERMINED`, or `CONFLICTED` where reports disagree |
| `LATITUDE`, `LONGITUDE`       | The Location. Both are blank for an Unlocated crash.                                                                                                                                                                                                                         |
| `ROAD_LOCATION_DESCRIPTION`   | The Location's name: streets joined by `&`, or a street and its block numbers. `UNKNOWN` for an Unlocated crash.                                                                                                                                                             |
| `STREET_FULL_NAME`            | Street                                                                                                                                                                                                                                                                       |
| `CROSS_STREET_FULL_NAME`      | Cross street. Always filled in when `INTERSECTION_CRASH` is `Y`. ICBC says it applies to intersections only, but 44,538 rows that aren't flagged as one have it too.                                                                                                         |
| `MUNICIPALITY_NAME`           | Municipality, from claim reports. Never blank.                                                                                                                                                                                                                               |
| `MUNICIPALITY_WITH_BOUNDARY`  | Municipality, naming all of them on a border. Blank for an Unlocated crash.                                                                                                                                                                                                  |
| `REGION`                      | `LOWER MAINLAND`, `VANCOUVER ISLAND`, `SOUTHERN INTERIOR`, `NORTH CENTRAL` or `UNKNOWN`                                                                                                                                                                                      |

The rest are `Y` or `N`:

| Column                            | `Y` when                                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `INTERSECTION_CRASH`              | At an intersection, including interchanges and ramps                                           |
| `MID_BLOCK_CRASH`                 | Between intersections, excluding bridges and tunnels                                           |
| `PARKING_LOT_FLAG`                | ICBC says: in a parking lot or with a parked vehicle. The data doesn't follow that; see below. |
| `PARKED_VEHICLE_FLAG`             | A vehicle involved was parked                                                                  |
| `PEDESTRIAN_FLAG`, `CYCLIST_FLAG` | A pedestrian or cyclist was involved                                                           |
| `MOTORCYCLE_FLAG`                 | A motorcycle was involved, including mopeds, scooters and trikes                               |
| `HEAVY_VEH_FLAG`                  | A vehicle over 10,900 kg was involved                                                          |
| `ANIMAL_FLAG`                     | An animal was involved                                                                         |

## The parking lot flag

Going by ICBC's description, every row with a parked vehicle would have `PARKING_LOT_FLAG`, but 43% of them don't:

| `PARKING_LOT_FLAG` | `PARKED_VEHICLE_FLAG` | Rows    |
| ------------------ | --------------------- | ------- |
| `Y`                | `Y`                   | 264,970 |
| `Y`                | `N`                   | 199,858 |
| `N`                | `Y`                   | 203,395 |
| `N`                | `N`                   | 784,913 |

So leaving out Parking lot crashes still leaves 203,395 rows with a parked vehicle. To leave those out too, use both flags.
