# kept-job.ts

## Purpose

The job of the recording a page has open: registers plans, keeps finished
stretches and decisions, gives them back.

## Public API

- `openJob(nav, contentKey, now) -> OpenedJob` - `open` with the job, or:
  - `held` - another tab has it;
  - `newer` - a newer page wrote one of its records;
  - `unreadable` - the files could not be listed or the job's record could
    not be read. Nothing was written or deleted, the lock is free again, and
    opening it once more asks once more;
  - `unavailable` - nothing can be kept here, or not under this content key.
- `KeptJob`:
  - `registerPlan({ name, census, stretches, line })` - adds this cut of the
    walk to the job's record. The same list of stretches again only gets a
    new start time. `kept-without-line` when the line has an empty piece
    or a number that is not finite: the plan is registered, with the line it had before, if any.
    Fields of the plan and the record that this page does not know stay.
  - `keep(stretchKey, { ply, look, facts })` - in place of an earlier
    attempt. An attempt of the same number replaces it as well.
  - `decide(stretchKey, attempt, decision)` - changes a record that exists,
    and only while it is of that attempt; never creates one.
  - `finished(stretchKeys)` - a map of what is known of each:
    - its facts - it is finished;
    - `unreadable` - the disk did not say, or a record lies there that this
      page cannot read;
    - no entry - it was never kept, or is not whole.
  - `files(stretchKey)` - the splat and the picture, null for a stretch that
    is not finished, or `unreadable` as above.
  - `close()` - finishes what was asked before, then lets the job go. After
    it a write answers `not-allowed` and a question `unreadable`.
- `KeepOutcome`:
  - `kept`;
  - `storage-failed` - the disk refused the write, or would not say what it
    would replace;
  - `superseded` - a newer attempt is kept already;
  - `not-allowed` - the job is closed, the input is none that could be read
    back (an empty splat, a failed run, no stretch key, an infinite number
    that must be known), an older record that nobody can read lies there, or
    a newer page's.

## Invariants & assumptions

- **"Could not be read" is never "not there".** No write replaces and no
  clean-up deletes anything because a read or a listing failed. A kept
  attempt whose splat could not be read is not replaced by an earlier one.
- **Every write asks the job's record as well:** newer or unreadable, and
  nothing is written into the job. An older one that nobody can read bars
  only its own replacement.
- **One queue per job,** reads included: no two writes overlap, and nothing
  is read half-way through one. It is one key of the framework's
  `utils/keyed-chain`; what a failed step answers is decided here.
- **Splat, picture, record, then the old files are deleted.** Every write
  has a new file name and the record makes the stretch exist, so a crash
  after any step leaves the old stretch or the new one.
- **The clean-up runs once, first in the queue.** It deletes files of a
  stretch that has no record, or whose record can be read and does not name
  them; a stretch being written looks just like that. It leaves a damaged
  record's files, and files it does not know. It deletes nothing at all in a
  job with a newer record, or with one it could not read.
- **A damaged record's files stay** until a new record has replaced it.
- **After a record's write reported an error, the record is read back.** It
  may have landed, and taking its files back would lose both attempts:
  - it names the new files: `kept`;
  - it names others, is damaged, or there is none: the new files are deleted;
  - it cannot be read: everything stays, and the answer is `storage-failed`.
    The next clean-up that can read it deletes what it does not name.
- **Three numbers may be unknown:** the training time and the two dB values.
  JSON has no number that is not finite; there it becomes `null` (without
  the value at the camera all metrics do), and the stretch is kept. Any
  other number that is not finite refuses the stretch.
- No finished stretch is deleted here but by its own newer attempt.
- After a crash in the middle of creating a stretch's very first record, an
  empty record may be left. It counts as damaged, so its files stay until
  the stretch is trained again or the job deleted.

## Example

```ts
const opened = await openJob(navigator, contentKey, Date.now);
if (opened.kind === "open") {
  await opened.job.keep(key, { ply, look, facts });
  await opened.job.close();
}
```

## Tests

`kept-stretches.test.ts` (a crash and a failure at every single disk step,
every single read or listing failing, late attempts, decisions, damaged,
newer, older and unreadable records) and
`kept-stretches.property.test.ts` (random orders of keep, decide, register,
reopen and ask, with a crash, a refused write or refused reads at any step:
what was reported kept is still finished, or said to be unreadable).
