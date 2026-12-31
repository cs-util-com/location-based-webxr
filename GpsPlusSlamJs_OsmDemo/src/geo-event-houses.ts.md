# `src/geo-event-houses.ts`

## Purpose

What a geo-event search asks about the ground, over the pipeline's index: how warm
a cell is, and whether it lies in a house. The rule for houses is `osm-h3/houses`;
this file adds what the search needs around it.

## Public API

- `searchHousesOf(index, table, category): SearchHouses`
  - `heatAt(cell)`: the heat in the category, 1 where nothing is mapped. A cell
    nobody has scored is scored now. `undefined` while its map tile is not here,
    and the tile is then among the missing ones.
    That is asked before the state of the cell: the picture is drawn over the
    rim of the map, and ground without its tile is then kept as empty.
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
newGeoEventFor({ ...search, heatAt: houses.heatAt, houses });
for (const tile of houses.takeMissingTiles()) await fetchTile(tile);
```

## Tests

`geo-event-houses.test.ts`: the whole hexagon is scored, heat is scored when it is
asked for, missing tiles are named once and dropped when a place has its answer.
Ground that was drawn without its map tile is unknown to `heatAt` and
`hexagonOf`, so no hall is taken while the ground outside waits for a tile.
The searches of the whole pipeline are in the same file: an event leaves a house,
the map tiles that a house reaches into are fetched, one that did not load for the
picture is asked for again, one that does not load ends the search, and every device gets the same quest in a tile (`demo-pipeline.ts.md`).
