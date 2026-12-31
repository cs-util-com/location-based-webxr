# `src/geo-event-houses.ts`

## Purpose

Which cells of a geo-event search lie in a house, over the pipeline's index. The
rule itself is `osm-h3/houses`; this file adds what the search needs around it.

## Public API

- `searchHousesOf(index, table, category): SearchHouses`
  - `groundAt(cell)`: `createHouseMap`'s answer for the category.
  - `hexagonOf(cell)`: the 343 small cells of its search hexagon of level 10. It
    scores them and the ground beside them first, because the search compares
    the heat of each with its neighbours.
  - `takeMissingTiles()`: the tiles that answers waited for since the last call,
    for houses and for scores.
  - `answered()`: the search calls it when a place has its answer. The tiles named
    on the way to it are dropped: each would be a download for nothing.

## Invariants & assumptions

- One per search. It remembers answers, and the pipeline can replace a tile
  between two searches.
- `hexagonOf` is asked only for a place in a usable house, which is rare: it
  scores the 7 chunks of the hexagon and the 12 around them.

## Examples

```ts
const houses = searchHousesOf(index, table, "walkable");
newGeoEventFor({ ...search, houses });
for (const tile of houses.takeMissingTiles()) await fetchTile(tile);
```

## Tests

`geo-event-houses.test.ts`: the whole hexagon is scored, missing tiles are named
once and dropped when a place has its answer. An event leaves a house, the map
tiles that a house reaches into are fetched, one that does not load ends the
search, and two players in one tile get the same quest or none.
