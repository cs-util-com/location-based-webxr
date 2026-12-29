# `worker/ground-level.ts`

## Purpose

Levels the ground under the water of the map cells the worker holds
(`createLevelWater` of `osm-h3`), and tells the city builder which cells that
concerns. Outside [`demo-worker.ts`](./demo-worker.ts.md) because a test cannot
import that file.

## Public API

- `createGroundLevel({ held, resultOf, frameOrigin })`: the leveller that
  [`createHeldTerrain`](./held-terrain.ts.md) takes, from the raw grid to the
  one every builder samples. It gives the raw grid back while no frame is known.
- `createGroundWater({ terrain, frameOrigin, centre }): GroundWater`: what
  [`city-builder.ts`](./city-builder.ts.md) asks.
  - `relevel()`: levels what the cells held now have brought.
  - `stampOf(cell)`: a number that differs when water changed other heights in
    the cell's box or up to 50 m beside it; 0 where it changed none.
  - `heightsFor(position)`: the grid with its version, undefined when the held
    one was sampled for another place.

No error modes: a cell without data has no water, and the sea is not levelled in it.

## Invariants & assumptions

- **Any order of loading ends on the same ground.** The raw grid is kept and the
  level one is made from it each time.
  - Terrain first (a first visit): the terrain's own reply carries raw heights.
    The first cell's reply carries the level ones (`CityUpdate.heights`), and the
    page takes both in one turn.
  - Map first (a repeated visit, better heights later): the terrain's reply is
    level already.
  - A further cell with more water: levelled before that cell is built.
- **Water rarely builds a cell again.** Seven cells arriving one by one in nine
  cities: with one stamp for the whole grid nearly every arrival would build
  every drawn cell again. By the cell's own box 1 of 189 drawn cells is built
  again, with the 50 m beside it 16. A piece of a way that reaches farther than
  that into another cell can stand on heights from before that cell's water.
- The water of one download is searched once; it is forgotten with the download.
- Cost per arrival with new water in Node on a server CPU: 60 to 280 ms, in
  Stockholm 0.7 s for the first cell. Nothing new costs under a millisecond.

## Examples

```ts
const terrain = createHeldTerrain(
  createGroundLevel({ held, resultOf, frameOrigin }),
);
const water = createGroundWater({ terrain, frameOrigin, centre });
```

## Tests

`ground-level.test.ts` joins the held terrain with the real city builder: water
after the terrain, before it, better heights under known water, a second cell's
water that builds only that cell, a hill in a cell not held yet, water that changes a drawn cell, ground of
another place.

`ground-level.property.test.ts`: the same ground and the same stamps in whatever
order the seven cells come.
