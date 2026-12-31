# `worker/forest-hold.ts`

## Purpose

Which worker messages hold the forest tiles back, and the count that tells
the forest provider (osm-h3's `createForestProvider`) to go on when the last of them
ends. Pulled out of `demo-worker.ts` so the list and the resume are tested.

## Public API

- `holdsForestTiles(kind)`: `true` for `update`, `cityPart` and `terrain`.
- `createForestHold(resume)` returns a `ForestHold`:
  - `busy()`: a holding job runs (`ForestWorld.busy`);
  - `begin(kind)`: counts the job when its kind holds, and returns its
    release. The release that brings the count to zero calls `resume`; a
    second call of one release does nothing.

## Invariants & assumptions

- **`update`, `cityPart` and `terrain` hold** for their whole dispatch: they
  await tile loads and the terrain gate, and a build rests for waiting messages
  ([`in-pieces.ts`](in-pieces.ts.md)). A forest tile in those gaps would stretch
  the build the user waits for. Between two cells the forests have their turn.
- **`terrainUpgrade` does not**: it idles in the DEM race (up to the
  preferred source's 45 s deadline, and on after an abort) and then
  describes the held field in one synchronous turn, which no forest tile can
  enter. Counting it held the forests for the whole race.
- The worker begins every message and releases it in the dispatch's
  `finally`, so an aborted or throwing job still releases.

## Examples

```ts
const forestHold = createForestHold(() => forests.resume());
const release = forestHold.begin(kind);
void handle(kind, payload, signal).finally(release);
```

## Tests

`worker/forest-hold.test.ts`: the holding kinds (`update`, `cityPart`, `terrain`) and
the ones that do not (`terrainUpgrade`, `forestTile`, `init`); one resume
when the last holding job ends, none while one still runs, a second release
ignored; a kind that does not hold neither holds nor resumes.
