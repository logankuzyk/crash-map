# Crash map

A map of crashes reported to ICBC across British Columbia, built from the data ICBC publishes.

## Language

**Crash**:
One crash reported to ICBC, usually through a claim. A row of ICBC's table can stand for several crashes that share the same details, so crashes are added up from the row's total, never counted by row.
_Avoid_: Accident, collision, incident

**Location**:
A point ICBC pins crashes to, nearly always an Intersection or a Block. Many Crashes share one Location, and ICBC calls its position approximate.
_Avoid_: Hotspot, spot, site, pin

**Intersection**:
A Location where two or more streets meet, named by those streets.
_Avoid_: Corner, junction

**Block**:
A Location on a stretch of one street, named by its range of house numbers.
_Avoid_: Mid-block, segment

**Location name**:
The short name the site gives a Location, made from ICBC's description: at most two streets, or a Block's house numbers and street. A third street is added only to tell two Locations apart.
_Avoid_: Label, description (that is ICBC's own wording)

**Municipality**:
The city, town or community ICBC records for a Crash.
_Avoid_: City, area, neighbourhood

**Place**:
Something search can find: an Intersection, a Block, a street or a Municipality. Only Intersections and Blocks are Locations with their own details.
_Avoid_: Address (a visitor types one, but search finds its Block), result

**Casualty crash**:
A Crash in which someone was injured or killed. The data doesn't separate deaths from injuries. Every other Crash is property damage only. The site's label is "Injury or death only".
_Avoid_: Serious crash, injury crash, fatal crash

**Parking lot crash**:
A Crash with ICBC's parking lot flag. ICBC describes the flag as covering parked vehicles too, but 43% of the crashes with a parked vehicle don't have it. Use Parking crash for what the site's switch hides.
_Avoid_: Off-street crash

**Parking crash**:
A Crash that ICBC flags as parking lot, parked vehicle or both.

**Involved**:
Who or what a Crash is flagged with: pedestrian, cyclist, motorcycle, heavy vehicle or animal. A Crash can have several or none.
_Avoid_: Victim, at fault

**Crash type**:
One of seven groups made from ICBC's 11 crash configurations: Rear end, Single vehicle, Side impact, Sideswipe, Head on, Other or Unclear.
_Avoid_: Configuration, cause

**Unclear**:
The Crash type for crashes ICBC records as undetermined or conflicted.
_Avoid_: Unknown, other

**Time of day**:
One of four 6-hour blocks: Overnight, Morning, Afternoon or Evening. Overnight starts at midnight.

**Located crash**:
A Crash whose row has a latitude and longitude, so it has a Location and can be drawn on the map.
_Avoid_: Mapped crash, geocoded crash

**Unlocated crash**:
A Crash without a latitude and longitude. It is in the totals for its municipality and region but can't be drawn on the map.
_Avoid_: Missing crash, unknown crash

**Coverage**:
The share of an area's Crashes that are Located crashes.
_Avoid_: Accuracy, completeness

**Default view**:
The Located crashes counted when no filter is chosen and both switches are off. It leaves out Parking crashes.

**In view**:
The Located crashes in the part of the map the menu doesn't cover. On a phone, that is the map above the folded sheet.
_Avoid_: Visible, on screen

**Highlight**:
A finding offered as a suggestion in the search box, which opens a set view of the map.
_Avoid_: Hotspot, insight, story

**Standout fact**:
The one kind of Crash that makes up a much larger share of a Location's Crashes than of the rest of its Municipality's, in the Default view. Most Locations have none.
_Avoid_: Insight, anomaly, risk

**Rank**:
A Location's place among those in its Municipality by number of Crashes, for the chosen filters. It is shown only near the top, and says nothing about danger.
_Avoid_: Rating, score, most dangerous

**Edition**:
One release of ICBC's crash data, covering five years. It is named for those years and the date ICBC made the data file, such as `2021-2025_2026-05-26`, and a copy of each is kept.
_Avoid_: Version, snapshot, dataset
