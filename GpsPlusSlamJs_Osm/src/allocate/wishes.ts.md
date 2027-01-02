# `allocate/wishes.ts`

## Purpose

Turns the ground of one field into a small result: which kinds want the field
and where each of them would stand. Ratings and slopes are needed only here and
can be dropped afterwards.

## Public API

- `AllocationSetup`: rules, seed and grid, and what an app may replace.
  - `rowFor(kind, field)`: the row of random numbers. Each call has to start the
    same row anew.
  - `outlineFor(kind, field, row)`: the ground of a kind in a field instead of
    the circle from the rules. It may take numbers from the row.
- `findSpots(setup, field, facts, { everyKind? }): SpotsAnswer`
  - `{ known: true, found }`: plain data for `Allocation.learn`.
  - `{ known: false, unratedCells, unslopedCells, unknownHouses }`: small cells
    `facts` knows nothing about yet, and whether a house was asked for that is
    not known yet. Nothing was decided. The house map names the tiles it needs
    (`takeMissingTiles`).
  - Throws `RangeError` for what no app can mean: a seed that is no finite
    number, a rating that is none, a slope that is none or below 0, a number of a
    row outside of 0 to below 1, and what `outlineShape` throws for an outline
    that is no ground. A rating below 0 is allowed and forbids ground, as 0 does.
- `drawOf(setup, kind, field)`: the first number of a row.
- `wantedKinds(setup, field)`: the kinds whose draw is below their share.
- `checkSeed(setup)`: throws the `RangeError` for the seed.

## Invariants & assumptions

- **Order in a row:** the share, then what `outlineFor` takes, then four numbers
  per try of the spot. An app that placed things before can keep its places.
- A kind without a promise is looked for only where its draw wins the field. A
  field that no kind wants needs no map data at all.
- A promised kind is looked for in every field, because any of them can be the
  one that keeps the promise.
- **At most 16 kinds** without a promise that want a field are looked at, the
  first by priority. Promised kinds are not counted and never dropped: they are
  looked for in every field anyway, and a field they have no ground in is free
  for the others.
- **A wrong number is refused, not taken for "not known yet".** Nobody would
  bring a better one, and the field would stay undecided for ever.
- The spots do not depend on shares, distances, priorities and promises. With
  `everyKind` an app can keep them when a designer changes one of these.
- They do depend on everything else, so whoever stores them keys them by all of
  it: the version of this package, the rating table and its columns, the contents
  of the map tiles, the grid, the seed, `rowFor` and `outlineFor`, `isKeptFree`,
  the slopes, whether `houses` were given, and of each kind its name, `groundSizeM`, `ratingColumn`,
  `minRating`, `maxSlopePercent` and `bestGroundFirst`.
- A slope is asked for only for kinds with a `maxSlopePercent`. A slope that
  is not known leaves the whole field open: it is never taken for flat.
- Houses are asked for once all ratings and slopes are known. One that is not
  known leaves the whole field open too. All kinds are looked at first, so that
  the tiles for all of them are named in one go.

## Examples

```ts
const answer = findSpots(setup, field, {
  ratingOf: (cell, column) => ratings.get(cell)?.[column],
});
if (answer.known) allocation.learn(answer.found);
```

## Tests

`wishes.test.ts`: what stored spots depend on, nothing is asked for a field
nobody wants, promises look
everywhere, unknown ground and houses, plain data, replaced rows and grounds, renamed
kinds, wrong ratings, slopes, rows and seeds, the limit of 16 with and without
promises.
