# Shared map and places

What the three prototypes next door share. Two classic scripts, no build step, no web request; they also work from `file://`. Load them in this order:

```html
<script src="../shared/map-data.js"></script>
<script src="../shared/places.js"></script>
```

- `AreaMap` is a real town (2.4 x 2.4 km). `AreaPlaces` puts invented places on it from a rule sheet.
- **Units:** metres, x to the east, **y to the north** (a canvas has y downwards, so turn it round), origin in the middle of the map. Slopes in percent. Every length and `radius` is on the ground.
- Treat everything the two globals hand out as read-only. To change a rule, change a copy (`copyRules`).
- `node check.mjs` checks what this page promises. It needs Node and no package.

## `AreaMap`

- `credit`: the text every page must show, `"© OpenStreetMap contributors"`.
- `origin`: the middle of the map, `{ lat: 49.411, lng: 8.698 }`.
- `half`: 1200, so the map runs from -1200 to 1200 in x and y.
- `fieldWidth`: 130, from flat side to flat side.
- `ratings`: the names of the five ratings, `["restingArea", "battleArea", "questGiver", "spawnPoint", "treasureReward"]`.
- `layers`: the map to draw, bottom first.
  - `ground`: `{ kind, name?, rings }`, `kind` is `town`, `forest`, `scrub`, `park`, `garden`, `grass`, `farmland`, `cemetery`, `sport`, `parking`, `square` or `railway`. Ground without a shape is plain land.
  - `water`: `{ kind, name?, rings }`.
  - `streams`: `{ kind, name?, points, width, bridge }`.
  - `streets`: the same fields, `kind` is `main`, `street`, `service`, `pedestrian`, `path` or `steps`.
  - `rails`: the same fields, `kind` is `rail` or `tram`.
  - `buildings`: `{ kind, name?, rings }`.
  - `rings` is a list of rings, a ring is a list of `[x, y]`. Fill all rings of one shape together with the rule `"evenodd"`, then holes stay open.
  - Example: `AreaMap.layers.streets[0].points[0]` is the start of the first street.
- `fields`: 333 hexagons, `fields[id].id === id`. Example, shortened:

  ```js
  AreaMap.fields[150];
  // { id: 150, x: 195, y: -112.6, corners: [[x, y], ...6], region: 6,
  //   neighbours: [151, 168, 167, 149, 132, 133], slope: 2,
  //   ratings: { restingArea: 1.05, battleArea: 0.75, questGiver: 2.05, ... } }
  ```

  - `ratings` go from 0 to 3, 1 is average. A field's rating is that of its better half; a single spot can be better or worse.
  - `smallGroup` groups seven fields, for promises under 0.6 km.

- `regions`: groups of 49 fields, about 0.9 km wide: `{ id, x, y, fields, whole, outline }`. `whole` is false when the rim of the map cuts it; only one region is whole. `outline` is a list of rings.
- `fieldAt(x, y)`: the field there, or null. Example: `AreaMap.fieldAt(195, -112).id` is 150.
- `roomAt(x, y)`: free metres around a spot, 0 on water and in a building.
- `ratingAt(rating, x, y)`: 0 to 3, example `AreaMap.ratingAt("questGiver", 195, -112)`.
- `slopeAt(x, y)`: percent.
- `groundUnder(rating, x, y, radius)`: `{ rating, slope }` with the worst rating and the steepest slope under a round place, or null when there is no room.
- `areaAt(x, y, { rating, minRating, maxSlope, within })`: the joined good ground a spot lies on, `{ rings, squareMetres, goesOn }`, or null when the ground there is not good enough.
  - `minRating` is 1, `maxSlope` null and `within` 250 metres when left out. `goesOn` says that the ground runs on beyond `within`.
  - Example: `AreaMap.areaAt(p.x, p.y, { rating: rule.ratingColumn ?? rule.kind, minRating: rule.minRating ?? 1, maxSlope: rule.maxSlope })`.
  - The rings are already smooth. They run across single buildings and small streets, so draw them under the buildings.

## `AreaPlaces`

- `sheet`: the rules of the example sheet, `{ kinds, overlap }`.
  - `kinds`: six rules. `null` is a blank cell.

    ```js
    AreaPlaces.sheet.kinds[1];
    // { kind: "questGiver", label: "Quest giver", note: "someone has a task here",
    //   priority: 3, groundSize: 6, oneFieldIn: 10, distanceToSame: 150,
    //   atLeastOnePer: 1, ratingColumn: null, minRating: null, maxSlope: null,
    //   bestGroundFirst: true }
    ```

    - `priority`: 1 goes first. `groundSize`: metres across. `atLeastOnePer`: kilometres.
    - Blank `ratingColumn`: the rating with the kind's own name. Blank `minRating`: 1. Blank `maxSlope`: any slope.

  - `overlap`: one entry per pair, `"apart"`, `"inside"` or metres. Example: `sheet.overlap["restingArea|battleArea"]` is 30. `apart` means not in the same field.

- `copyRules(rules)`: a copy to change.
- `pairKey(rules, a, b)`: the key of a pair, whichever way round. `pairRule(rules, a, b)`: its value.
- `allocate({ rules, seed })`: puts the places on the map. Without arguments: the sheet and seed 1. The seed is a number or a text.

  ```js
  const rules = AreaPlaces.copyRules(AreaPlaces.sheet);
  rules.kinds[0].minRating = 1.5;
  const result = AreaPlaces.allocate({ rules, seed: 7 });
  ```

  - `places`: `{ id, kind, field, x, y, radius, rating, slope, by, missing, missingTo, guestOf, guest }`.
    - `id` is kind and field, for example `"restingArea-11"`, so the same place keeps its id from one result to the next.
    - `by` is `"chance"` or `"promise"`.
    - `missing`: metres missing to a wished distance, 0 when nothing is missing; `missingTo` is the id of that place. Only a promise can shorten a distance.
    - `guestOf`: the id of the place it lies inside; `guest`: the id of the place inside it; else null.
    - `rating` is a number: the worst rating under the place.
  - `counts[kind]`: `{ fields, fitting, askedOneIn, asked, reached, reachedOneIn, byPromise, shortened, guests }`.
    - `fields`: all fields. `fitting`: fields with a spot good enough for this kind. `asked`: `fitting / oneFieldIn`, rounded. `reached`: places there are.
    - `reached` can be a little above `asked`, by luck or by promises. `reachedOneIn` is null when there is no place.
  - `reasons[field][kind]`: why this kind is not in this field. A kind that is there has no entry.
    - `{ why: "notDrawn" }`
    - `{ why: "ratingTooLow", best, needed }`
    - `{ why: "tooSteep", flattest, allowed }`
    - `{ why: "noRoom", needed }`, metres across
    - `{ why: "takenBy", place }`
    - `{ why: "tooNear", place, distance, needed }`, metres
    - Example: `result.reasons[150].spawnPoint` is `{ why: "ratingTooLow", best: 0.85, needed: 1.5 }`.
  - `brokenPromises`: `{ kind, fields }`, the fields without any spot for a promised place.
  - `seed`: the seed it was made with.

- `diff(before, after)`: two results of `allocate`, gives `{ went, came, stayed, moved }`. The first three are lists of places. `moved` lists `{ from, to }`: places that stayed in their field on another spot; they are also in `stayed`.
- `loadingState(progress)`: 0 to 1, gives `{ decided, waiting }`, two lists of field ids. Near the middle field by field, further out whole regions at once. Example: `AreaPlaces.loadingState(0.4).decided.length` is 37.
- `brokenSheet`: three mistakes, for example `{ tab: "Kinds", cell: "D7", found: "40 m", write: "write a number without a unit, for example 40" }`.

## Good to know

- **To see a shortened distance,** set `distanceToSame` of `questGiver` to 600 and take seed 1. With the values of the sheet none was needed in 200 seeds.
- **To see guests,** look for treasures on a battle ground; about three of four seeds have at least one.
- **A rare battle** is truly rare: about every third seed has none.
- **A lower share is calm:** changing `oneFieldIn` never swaps places of that kind, it only adds or takes away. Other kinds can still move aside.
- A kind that comes later in `priority` can lose places when an earlier kind gets more.
- A region needs at least 25 fields on the map before a promise counts for it.
