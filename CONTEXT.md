# Crash map

A map of crashes reported to ICBC across British Columbia, built from the data ICBC publishes.

## Language

**Crash**:
One crash reported to ICBC, usually through a claim. A row of ICBC's table can stand for several crashes that share the same details, so crashes are added up from the row's total, never counted by row.
_Avoid_: Accident, collision, incident

**Location**:
A point ICBC pins crashes to: an intersection or a segment of road. Many Crashes share one Location, and ICBC calls its position approximate.
_Avoid_: Hotspot, spot, site, pin

**Casualty crash**:
A Crash in which someone was injured or killed. The data doesn't separate deaths from injuries. Every other Crash is property damage only.
_Avoid_: Serious crash, injury crash, fatal crash

**Parking lot crash**:
A Crash with ICBC's parking lot flag. ICBC describes the flag as "in a parking lot or with a parked vehicle", but many Crashes with a parked vehicle don't have it, so it doesn't cover every one of those. Whether a parked vehicle was involved is a separate flag.
_Avoid_: Off-street crash

**Located crash**:
A Crash whose row has a latitude and longitude, so it has a Location and can be drawn on the map.
_Avoid_: Mapped crash, geocoded crash

**Unlocated crash**:
A Crash without a latitude and longitude. It is in the totals for its municipality and region but can't be drawn on the map.
_Avoid_: Missing crash, unknown crash

**Edition**:
One release of ICBC's crash data, covering five years. It is named for those years and the date ICBC made the data file, such as `2021-2025_2026-05-26`, and a copy of each is kept.
_Avoid_: Version, snapshot, dataset
