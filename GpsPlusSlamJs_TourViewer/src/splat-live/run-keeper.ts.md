# run-keeper.ts

## Purpose

Keeps the live page's run in the browser's private storage while it goes on: when, one
write after the other, under a lock.

## Public API

- `createRunKeeper({ nav, now, log, logText, onKept }) -> RunKeeper`; `nav` is `navigator` in
  the page, `onKept(kept)` hears whether a crash would leave every splat of the run.
  - `look(onRun?)` - what an earlier visit left (`Found` of `kept-run.ts`), `held` when another
    tab has a run, `unreadable` when the browser does not say whether one has, or `unavailable`. `onRun` is called once a run is known to lie there.
  - `begin(start, recording?)` - a new run trains its first piece; the recording is for the
    pieces after it.
  - `next(start)` - the run goes on with this piece, a new one or one that was found.
  - `sharpen(start, first)` - the finished run of one piece goes on in a longer one: the splats
    that come now are stored beside `first`. A run that was saved is stored anew.
  - `savedOne("first" | "sharper")` - one of the two splats is in a file, the other is not: that is
    noted, and all stays stored.
  - `leaveOut({ number, why })` - the run goes on without this piece; what is stored of it
    goes.
  - `splat(splat, "now"?)`, `flush()` - the newest splat of the piece in progress, and "store
    every one that is not yet".
  - `goOn()` - notes a try; `enough()` - ends the piece, or its longer run, with the newest splat it has. One
    the disk does not have yet is stored for it, and until then the piece counts as on its way.
  - `saved(first?)` - deletes the run for good, once `first` is over, whatever came of it, or after 5 s; nothing is stored after it until the next `begin`.

Example: `keeper.begin(start); keeper.splat(newest);`

## Invariants & assumptions

- **No call throws or holds up the training.** Where nothing can be stored the log says why,
  once for each reason, `onKept(false)` is called, and the next splat tries again.
- **When:** the first splat at once, then one that comes a minute or more after the last
  was asked for, and at `"now"` and `flush()`. So up to a minute and one renewal are lost.
  A minute is not measured: it weighs 60 MB of writing against the work lost.
- **Pieces are stored each by itself.** One that does not fit is tried again with every later
  write, the others are stored all the same, and `onKept(false)` stands until all are there.
- **The first splat is never written over by a longer run.** Both are kept until both
  are saved, with the photos; a newer splat of the longer run is unsaved again. The longer one is stored only once the first is on the disk; where there is no room
  for both, `onKept(false)` is called and the first one stays.
- **The photos of a piece of several go once it is over,** and the recording once every piece has a splat
  or was left out: nothing needs them then. A run of one piece keeps its photos until it is
  saved, so that it can still be made sharper after a reload.
- **The recording is stored after the first splat,** once. It is worth less than a splat: it
  can be opened again. So it makes room for one that does not fit, but for a run that came
  back, which reads it from the disk. Without it a crash leaves the pieces that were begun.
- **Never two writes at once.** While one runs, the next waits, and of several only the
  newest splat is written.
- **One lock for the one run,** taken when a run is found or begun and held until the page
  goes or the run is saved. Another tab then stores, replaces and offers nothing. A page
  that finds nothing lets it go. A reload can meet its own old lock, so `look` asks five
  times within two seconds.
- **Another recording's run replaces the one that lies there with its first splat,** not
  before; and only when this tab was shown that run (`look`). One that another tab left
  since is not replaced: this run is then not stored, and the page says so.
- **A silent storage:** `look` and `goOn` are waited for at most 5 s, a `look` that has found a
  run 3 minutes more: it reads every finished splat, 620 MB for ten pieces. A write that takes
  over a minute is told of, and the ones after it still wait for it.
- The store asks for persistent storage with its first file and does not wait for the
  answer (`../draft-store-root.ts`).
- `goOn` is noted before the card is touched. A newer splat sets the count back.

## Tests

`run-keeper.test.ts`, `run-keeper.property.test.ts` on a storage in memory whose every step
can fail or end the tab; `sharper-kept.test.ts` and `sharper-kept.property.test.ts`, the same
for a longer run; `live-return.test.ts` (the page's whole way);
`playwright-tests/splat-live-return.spec.js` (real storage and locks).
