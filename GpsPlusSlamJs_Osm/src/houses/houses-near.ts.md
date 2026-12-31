# `houses/houses-near.ts`

## Purpose

The houses that stand on the ground of a chunk, each with all its parts, from
the map tiles an `AffordanceIndex` holds. `house-map.ts` asks it; it is no part
of the public API.

## Public API

- `new HousesNear(index).near(chunk): Known<readonly House[]>`
  - `{ value }`: the houses that touch the box of the chunk.
  - `{ missing }`: the map tiles that have to come first.
- `House`: `id` and `pieces`, closed rings with their boxes.
- `isStill(known, index)`: whether an answer still holds. A missing tile may
  have come since.

## Invariants & assumptions

- **What a house is** says `solidBuildingFootprints`, which also keeps a walker
  out of walls. Below the ground and above it (`min_height`) there is none.
- **One house** is an outline tagged `building` with all its parts, or a part
  that lies in no outline.
- **Under a roof on posts is no house.** The parts of an outline tagged
  `building=roof` are its posts and arcades. A house with an outline of its own
  under such a roof stays one.
- **A part without walls is no house:** `building:part=roof` and `wall=no`. An
  open market is often drawn as an outline whose only parts are such roofs.
- No other kind of building is left out. A carport or a greenhouse is a house.
- `tunnel=building_passage` is not looked at: the passage counts as house.
- **An answer follows from the tiles that touch the ground asked for** and the
  houses on it, never from all that are held (`tilesTouching`). While one of
  them is missing there is no answer.
- Of a house in two states the one in the tile with the higher id counts, as
  for the ratings. Where it is no building in that tile there is no house, also
  when only the far end of the older copy touches that tile.
- **A house that none of its own tiles knows is still a house.** The box of a
  tile's download is larger than its hexagon, so the next tile can bring a house
  that was mapped after the older tile was downloaded. That tile is then asked
  along with the house's own ones, for its parts too. It is seen only from
  chunks that touch the tile which knows it.
- Two caches, 1,024 chunks and 8,192 houses. The buildings of a tile are sorted
  into squares of about 110 m once and go with the tile.
- Not made for buildings on 180 degrees or around a pole.

## Examples

```ts
const near = new HousesNear(index).near(chunk);
if ("missing" in near) await fetchAll(near.missing);
```

## Tests

`house-map.test.ts` and `house-map.property.test.ts`: outlines with parts, roofs,
parts without walls, a kiosk under a roof, missing tiles, a house in two states,
a house that is gone in one of them, map objects and tiles in another order.
A house that only the next tile knows, on either side of a rim.
