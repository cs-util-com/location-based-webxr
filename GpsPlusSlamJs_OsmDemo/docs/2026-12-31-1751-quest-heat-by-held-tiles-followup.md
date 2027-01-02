# The heat of a quest search depends on the map tiles a device holds

The search for a geo-event gives every device the same quest in a tile, with one
exception that is still open.

- **The case.** A map server names an area for a tile only where the line or a corner of
  the area lies in the box of that tile. An area that surrounds the whole box is named only
  for a tile farther out. A device that holds only the inner tile rates the ground there
  without it. One that came from the shore or the edge of the forest holds the outer tile as
  well and rates it with the area. The two can have different quests.
  - It concerns the whole inner tile, not only its rim.
  - Houses do not have it: `house-map.ts` reads `settledRatings`, which go by a fixed set of
    tiles.
- **The way out.** Read the heat of the search from `AffordanceIndex.settledRatings`, as
  `house-map.ts` does. The rating of a chunk then follows from the tiles that touch it, and
  every device has to hold those. The area above stays unseen, but for everyone alike.
- **What it costs in downloads.** Measured on 2,400 random places between 60 degrees south
  and 70 north, for a player whose picture is drawn (six rings of chunks):
  - A search that ends with its first ten places needs 0.65 further map tiles on average
    today and 1.21 then, so 0.56 more. 48 % of the places need at least one more, at most 3.
  - One that goes through all ten batches needs 1.03 today and 1.43 then, so 0.40 more. 32 %
    of the places need at least one more, at most 2.
  - The tiles that houses wait for today are not counted, so the difference is an upper
    estimate.
- **How often a real place differs.** Not once in the sample, which is small and has mostly
  towns:
  - 16 captured places, and the 18 map tiles around each (288): no ground in them
    rates differently for a device that also holds the captured tile (`battleArea` and
    `walkable`, 49 cells per tile). A forest planted around such a tile was found by the same
    check.
  - The 5 large rated areas in these places (three waters of 5 to 22 km, a forest of
    5 km, a residential area of 3 km) have ground in 85 map tiles. All 85 name them.
  - Three devices each in 96 searches (16 places, 6 quarter hours, `battleArea`): one that
    had loaded nothing else, and two that had come through all map tiles around, in opposite
    orders, and stood elsewhere. All three had the same answer every time.
  - The case needs an area wider than a map tile, about 3 km in every direction, that the
    rule table rates. The middle of a large lake, a large forest or a desert has it. No
    captured place lies in one, so this says nothing about how often it happens there.
- **Other costs of the way out, not measured.** `settledRatings` scores each chunk for itself
  and keeps nothing: 36 to 41 % longer than the scoring of today on two places, and up to
  3.2 times as long (`affordance-index.ts.md`). The search would have to keep the ratings
  itself.
- **When to do it.** When quests are to be used in large forests or on large lakes, or when two
  players report different quests in one tile. Against it speaks the download: one map tile
  takes 15 to 90 s on a phone, and the player waits for it.
