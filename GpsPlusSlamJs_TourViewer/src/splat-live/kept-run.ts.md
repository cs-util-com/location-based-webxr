# kept-run.ts

## Purpose

The live page's one kept run on the disk, one step after the other. A run has one piece or
several, each with its start and its newest splat. Beside a finished splat there can be the
newest one of a longer run that makes it sharper.

## Public API

The caller holds the run's lock and lets one call end before the next
(`run-keeper.ts`). `store` is the draft store of the page's namespace, `id` the run's own
name, `spared` the files no record names yet that must stay.

- `findRun(store) -> Found` - `found` with the pieces (each with its number, its start and
  its splat in memory), the pieces left out, the recording for those that wait, the log and
  `stopped`, how often it stopped in a row; or `none`, `newer` (of another version of the
  page), `unreadable` (the disk did not say) or `damaged` (it was read, and is no run; `id`
  names the one its record speaks of).
- `writeStart(store, start) -> StoredStart | null` - a file that no record names yet.
- `writeSplat(store, { id, number, start, splat, ... }) -> KeepOutcome` - the newest splat of a
  piece, in place of its older one and beside the other pieces; or the first of a run, in
  place of a damaged record or of the run `replaces`. `longer: true` puts it beside the
  piece's first splat, and is refused where that is not on the disk. `another-run` when any other lies
  there. `more: false` lets go of the recording.
- `writeRecording(store, id, zip, spared)` - the recording, for the pieces that wait.
- `noteRun(store, id, change, spared)` - changes the record, then deletes what it no longer
  names. `removeRun(store, id)` - deletes this run and no other, false when it may still be
  there. `sweep(store, spared)` - deletes what the record does not name.

Example: `if ((await writeSplat(store, write)) === "kept") ...`

## Invariants & assumptions

- **At every moment each stored piece has one whole splat on the disk:** the new file, then
  the record that names it, then what no record names goes. A write swaps a file in whole or
  not at all, so a crash after any step leaves the splat before it or the new one, and the
  other pieces untouched.
- **A longer run never touches the first splat:** its own has its own file and its own place in
  the record. One that is not whole, or cannot be read just now, is left out of what is found
  (`sharper: null`, `unread: true`), and the first one comes back. Its file and its place in the record stay
  until a new longer run's splat takes them.
- **The record makes the run exist.** Photos of another recording that no record names yet
  do not replace anything.
- **"Could not be read" is not "not there":** nothing is replaced or deleted because a read
  or a listing failed. A record of another version is left alone, with all files.
- **A piece that is not whole does not take the others with it:** it is missing in what is
  found, and can be made again. Only a run without any whole piece is `damaged`.
- A damaged record was read: a new run may take its place. An empty one is none: a crash
  made its file and never filled it. A record without pieces (all so far were left out) is
  none too, and is deleted when it is found.
- After a record's write reported an error it is read back: it can have landed, and taking
  its splat away would lose both.
- A deletion begins with the record, so half of one leaves no run that names a missing file.
- During a write a piece has two splats on the disk, three while it is made sharper, and for another recording there are also
  both runs' photos.
- A power cut can lose what the system had not written out yet; the sizes in the record
  then tell the piece as damaged.

## Tests

`run-keeper.test.ts` (each step dying and failing in turn, each look failing in turn, torn
writes, several pieces), `run-keeper.property.test.ts` (any order of them);
`sharper-kept.test.ts` and `sharper-kept.property.test.ts`, the same for a longer run.
