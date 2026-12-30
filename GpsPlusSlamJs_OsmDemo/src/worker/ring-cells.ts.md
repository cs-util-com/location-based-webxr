# `worker/ring-cells.ts`

## Purpose

The neighbour ring: the six res-7 fetch cells around the cell the target lies
in (the prefetch's `fetchWorkingSet` minus the centre), held for drawing
beside the pipeline's index. On by default; with `ring=off` the worker builds
none and only the index's data is drawn.

## Public API

- `createRingCells(): RingCells`
  - `follow(position, indexed)`: re-centres on the fetch cell `position` lies
    in and returns the ring cells still to fetch (never the centre, which the
    user's own update fetches), nearest `position`
    first (ties by cell id, longitude differences wrapped so the
    antimeridian is near): wanted, neither held nor seen failing, and after
    them the failed cells due for another try. Wanted is the six
    neighbours minus those `indexed(tile)` says the index holds. Releases
    every held cell that left the ring or that the index now holds (each
    release moves `version`). A new centre forgets the old centre's
    failures.
  - `accept(result)`: holds a fetched tile if its cell is still wanted and
    not held; true when held. A tile that lands after its cell left the ring
    is dropped.
  - `fail(tile)`: notes a failed fetch of a wanted cell; true when noted,
    false when it was already.
  - `retry(tile)`: makes a failed cell due again, so `follow` lists it. It
    counts as failed until `accept` takes its data, so `settled` holds.
  - `position` (the one last followed) and `visit` (moves with every new
    centre), for `ring-prefetch.ts`.
  - `holds(tile)`, `wants(tile)` (a ring cell wanted and not held),
    `tiles()` (the held cells, nearest first), `resultOf(tile)` (a held cell's
    data as it was fetched),
    `generationOf(tile)` (2 and up, never reused; 1 is the index's),
    `features()` (the held cells merged with `mergeTiles`, cached per
    `version`), `version` and `status()`.
- `RingStatus`: `{ wanted, held, failed, settled, version }`; `settled`
  when every wanted cell is held or failed, `version` the held data's, which
  a failure does not move (the page asks for a cell only for a new one).
- `noNeighbourDue(ring, skipNeighbours)`: whether each neighbour is held or failed; true
  without a ring and with the data saver. The city's builder waits for it with what it
  builds once for all cells.
- `ringPrefetchFetch(fetchTile, ring, { changed, refused, dropped })`: the prefetch queue's
  `fetchTile` with the ring on. A result goes to `accept`, also after an
  abort (`accept` refuses a cell the ring no longer wants); a rejection
  marks the cell failed unless the signal was aborted. `changed` runs
  whenever the ring changed, `refused` after every failure of a wanted cell
  that was not an abort, and `dropped` when an aborted fetch rejects for a
  cell the ring still `wants` (`ring-prefetch.ts` answers both).
- `ringAwareWorld(index, ring)`: what the forest provider reads. Without a ring
  it is the index alone.
  With one, `features()` adds the ring's features the index does not hold
  (a shared feature is the index's), `generationOf` is 1 for an index tile
  and the ring's generation for a ring tile, and `featuresVersion` is the
  index's tile count plus the ring's `version`.

- `drawnTiles(loadedTiles, ring)`: the fetch tiles the drawing covers, the
  loaded ones and the held ring cells; without a ring it is `loadedTiles`. The
  city's builder chooses its cells from them (`city-builder.ts`), and the
  forest window is their box cut to the drawn ground.
- `prefetchList(position, ring, index, skipNeighbours)`: what the prefetch is
  given after the visible work: `ring.follow`'s answer, or without a ring the
  index's `neighbourTilesFor`. Nothing with `skipNeighbours` (the data saver).
  Never the user's own cell: the update has just asked for it, and a refused
  one is asked for again after a wait ([`own-cell-retry.ts`](own-cell-retry.ts.md)).
- `leaveBehind(position, prefetch, ring, index)`: what the worker does
  before the user's own fetch: moves the ring to `position`, then
  `prefetch.retain`s the new neighbours. Without the ring it is the `retain`
  alone.

## Invariants & assumptions

- **The ring moves before the old requests are dropped.** An aborted request
  settles while the user's fetch runs; a ring still on the old centre would
  want its cell and have it fetched, and drawn, for the place left. The
  worker's later `follow` at the same position then only returns the list.

- **An abort is not the end of a wanted cell.** A cache read may ignore the
  abort, and a tap back can want the cell again while its fetch is still in
  flight; the queue then neither aborts nor re-queues it, so whatever that
  fetch settles with is the cell's one chance. Dropping it left the ring
  `loading` for good (and an orbit waiting on it never started).

- **Outside the index, on purpose.** The index only grows; the ring must let
  go of cells a move leaves behind, or a walk would hold every cell it
  passed. Scoring, regions, routes and obstacles stay the index's; the ring
  adds drawn geometry and forest features only.
- **Never a second fetch.** The ring is filled by the prefetch queue, which
  pulls the same six cells through the caching source after the centre's
  visible work. `demo-worker.ts` hands each prefetched tile
  to `accept` (or a failure to `fail`) instead of only warming the cache, and
  the prefetch list is `follow`'s answer, so a held cell is not asked again
  and a failed one only when `retry` made it due.
- **Bounded.** At most six cells are held at once; memory beyond the centre
  is those six cells' features (the perf log counts them as `ring` features).
- **Versions only count up**, so the forest provider and the page see every
  change, a release included.
- The drawn area is still the ground square (`TERRAIN_EXTENT_M` around the
  target): the ring fills the parts of the square the centre cell alone left
  empty; it does not widen the ground, the terrain or the far plane.

## Examples

```ts
const ring = createRingCells();
prefetch.replace(prefetchList(position, ring, pipeline, false));
// later, per prefetched tile:
const fetchTile = ringPrefetchFetch(speculative, ring, {
  changed: () => postToMain({ notice: "ringChanged", ring: ring.status() }),
  refused: retryLater,
  dropped: askAgain,
});
const cells = drawnTiles(pipeline.loadedTiles(), ring);
const data = cells.map(
  (cell) => pipeline.tileResult(cell) ?? ring.resultOf(cell),
);
```

## Tests

- `ring-cells.test.ts`: the order (six neighbours nearest first, the index's
  cells left out, asking only for cells neither held nor failed, settling when
  all are answered); a move (follows the new centre and releases the cells
  that left, drops a late tile, forgets the old centre's failures); the
  order across the antimeridian; an aborted cell wanted again before it settles (its data
  is taken, its rejection is reported as dropped, not as a change); a cell in flight when a move leaves it
  behind (no notice, not taken in); the prefetch given nothing when the
  neighbours are skipped, and never the own cell; the features version and the generations
  moving as cells come and go; the
  features (ring added to the index, the index winning a shared feature;
  without a ring the index alone, versioned by its tile count); the tiles the
  drawing covers (held cells only, none without a ring); and a forest
  tile over a ring cell answering from the ring's data instead of waiting.
- `bridges-last.test.ts`: `noNeighbourDue` with a neighbour that is refused and one that
  never answers.
- `playwright-tests/data-and-caching.spec.js` ("the neighbour ring"): the
  browser run of the default page and of `ring=off`. It also pins the
  worker's two uses of `drawnTiles` (the painted ground's extent and the
  forest tiles' answers) and its call of `leaveBehind` (no notice between a
  jump and the new place's first reply), and that an arriving cell costs its
  own build and no refresh and a refused one no build, read from the worker's
  messages.
