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
  - `{ known: false, unratedCells, unslopedCells }`: small cells `facts` knows
    nothing about yet. Nothing was decided.
  - Throws what `outlineShape` throws for an outline that is no ground.
- `drawOf(setup, kind, field)`: the first number of a row.
- `wantedKinds(setup, field)`: the kinds whose draw is below their share.

## Invariants & assumptions

- **Order in a row:** the share, then what `outlineFor` takes, then four numbers
  per try of the spot. An app that placed things before can keep its places.
- A kind without a promise is looked for only where its draw wins the field. A
  field that no kind wants needs no map data at all.
- A promised kind is looked for in every field, because any of them can be the
  one that keeps the promise.
- **At most 16 kinds** that want a field are looked at, the first by priority.
  Promised kinds are not counted: their promise holds with any number of them.
- The spots do not depend on shares, distances and promises. With `everyKind`
  an app can keep them when a designer changes one of these.
- A slope is asked for only for kinds with a `maxSlopePercent`. A slope that
  is not known leaves the whole field open: it is never taken for flat.

## Examples

```ts
const answer = findSpots(setup, field, {
  ratingOf: (cell, column) => ratings.get(cell)?.[column],
});
if (answer.known) allocation.learn(answer.found);
```

## Tests

`wishes.test.ts`: nothing is asked for a field nobody wants, promises look
everywhere, unknown ground, plain data, replaced rows and grounds, renamed
kinds, the limit of 16.
