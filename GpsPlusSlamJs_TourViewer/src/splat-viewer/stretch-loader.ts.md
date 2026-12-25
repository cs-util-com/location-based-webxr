# stretch-loader.ts

## Purpose

Loads the stretches a person needs and lets the others go, following the
viewer's store.

## Public API

- `followWalk({ store, file, readStretch, layer, onNote, now, limitMs? }) ->
stop` - follows the store until stopped or until the page is. `file` is the id
  of the opening. The layer stays the caller's to dispose.
- `LOAD_LIMIT_MS` - 60 s of seen time for reading one stretch, and as much again
  for drawing it.
- `LoadNote` - each step, for the log.

## Invariants & assumptions

- Which ones and in what order is `heldAt`'s (`viewer-slice.ts`); how many is
  `keep` in the store.
- **A far one is let go before the next one is read**, so never more than
  `keep` are held. While one loads its PLY is in the page as well.
- One stretch loads at a time. One that is no longer wanted when it arrives is
  let go at once.
- During a leap the old place's stretches stay until the cover is closed.
- A stretch that is refused leaves the others in place. When none is left the
  page stops, with the last reason.
- One whose reading or drawing throws is refused as one that cannot be drawn
  (`stuck`), with the error's own words in the log. Nothing stays "loading".
- **The limit is a guess.** A load that fails says so by itself; the limit is
  for one that hangs, as where a page's policy forbids the renderer's
  `blob:` workers. A phone that needs more than a minute for one stretch would
  be stopped wrongly; none was measured.

## Example

```ts
const stop = followWalk({ store, file, layer, ...read, onNote, now });
```

## Tests

`stretch-loader.test.ts`: the order, a whole walk with room for two, a leap,
one at a time, a refused stretch, none left, a reading or a
drawing that never ends or throws, stopping.
