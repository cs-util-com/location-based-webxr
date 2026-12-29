# kept-run.ts

## Purpose

The live page's one kept run on the disk, one step after the other.

## Public API

The caller holds the run's lock and lets one call end before the next
(`run-keeper.ts`). `store` is the draft store of the page's namespace.

- `findRun(store) -> Found` - `found` with the start, the splat (in memory), the log and
  `stopped`, how often it stopped in a row with this splat as its newest; or `none`,
  `newer` (of another version of the page), `unreadable` (the disk did not say) or
  `damaged` (it was read, and is no run; `start` names the one its record speaks of).
- `writeStart(store, start) -> StoredStart | null` - a file that no record names yet.
- `writeSplat(store, start, splat, log, replaces?) -> KeepOutcome` - the newest splat of the
  run, in place of its older one, of a damaged record or of the run begun with `replaces`;
  `another-run` when any other lies there.
- `noteRun(store, start, change)` - changes the record only; `removeRun(store, start)` -
  deletes this run and no other, false when it may still be there; `sweep(store)` -
  deletes what the record does not name.

Example: `if ((await writeSplat(store, start, splat, log)) === "kept") ...`

## Invariants & assumptions

- **At every moment one whole splat is on the disk:** the new file, then the record that
  names it, then what no record names goes. A write swaps a file in whole or not at all,
  so a crash after any step leaves the run before it or the new one.
- **The record makes the run exist.** Photos of another recording that no record names yet
  do not replace anything.
- **"Could not be read" is not "not there":** nothing is replaced or deleted because a read
  or a listing failed. A record of another version is left alone, with all files.
- A damaged record was read: a new run may take its place. An empty one is none: a crash
  made its file and never filled it.
- After a record's write reported an error it is read back: it can have landed, and taking
  its splat away would lose both.
- A deletion begins with the record, so half of one leaves no run that names a missing file.
- During a write there are two splats on the disk, and for another recording also both
  runs' photos.
- A power cut can lose what the system had not written out yet; the sizes in the record
  then tell the run as damaged.

## Tests

`run-keeper.test.ts` (each step dying and failing in turn, each look failing in turn, torn
writes), `run-keeper.property.test.ts` (any order of them).
