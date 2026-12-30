# run-keeper.ts

## Purpose

Keeps the live page's run in the browser's private storage while it goes on: when, one
write after the other, under a lock.

## Public API

- `createRunKeeper({ nav, now, log, logText, onKept }) -> RunKeeper`; `nav` is `navigator` in
  the page, `onKept(kept)` hears whether the newest stored splat outlives a crash.
  - `look()` - what an earlier visit left (`Found` of `kept-run.ts`), `held` when another
    tab has a run, or `unavailable`.
  - `begin(start)` - a new run trains.
  - `splat(splat, "now"?)`, `flush()` - the newest splat, and "store it if it is not yet".
  - `goOn()` - notes a try; `enough()` - notes that the run ends with the splat it has.
  - `saved()` - deletes the run for good; nothing is stored after it until the next `begin`.

Example: `keeper.begin(start); keeper.splat(newest);`

## Invariants & assumptions

- **No call throws or holds up the training.** Where nothing can be stored the log says why,
  once for each reason, `onKept(false)` is called, and the next splat tries again.
- **When:** the first splat at once, then one that comes a minute or more after the last
  was asked for, and at `"now"` and `flush()`. So up to a minute and one renewal are lost.
  A minute is not measured: it weighs 60 MB of writing against the work lost.
- **Never two writes at once.** While one runs, the next waits, and of several only the
  newest splat is written.
- **One lock for the one run,** taken when a run is found or begun and held until the page
  goes or the run is saved. Another tab then stores, replaces and offers nothing. A page
  that finds nothing lets it go. A reload can meet its own old lock, so `look` asks five
  times within two seconds.
- **Another recording's run replaces the one that lies there with its first splat,** not
  before; and only when this tab was shown that run (`look`). One that another tab left
  since is not replaced: this run is then not stored, and the page says so.
- **A silent storage:** `look` and `goOn` are waited for at most 5 s. A write that takes
  over a minute is told of, and the ones after it still wait for it.
- The store asks for persistent storage with its first file and does not wait for the
  answer (`../draft-store-root.ts`).
- `goOn` is noted before the card is touched. A newer splat sets the count back.

## Tests

`run-keeper.test.ts`, `run-keeper.property.test.ts` on a storage in memory whose every step
can fail or end the tab; `live-return.test.ts` (the page's whole way);
`playwright-tests/splat-live-return.spec.js` (real storage and locks).
