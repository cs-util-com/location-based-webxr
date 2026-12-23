# kept-job.ts

## Purpose

The job of the recording a page has open: registers plans, keeps finished
stretches and decisions, gives them back.

## Public API

- `openJob(nav, contentKey, now) -> OpenedJob` - `open` with the job, or
  `held`, `newer` (a newer page wrote one of its records) or `unavailable`.
- `KeptJob`:
  - `registerPlan({ name, census, stretches, line })` - adds this cut of the
    walk to the job's record. The same list of stretches again only gets a
    new start time. `kept-without-line` when the line holds a number that is
    not finite: the plan is registered, with the line it had before, if any.
  - `keep(stretchKey, { ply, look, facts })` - in place of an earlier
    attempt. An attempt of the same number replaces it as well.
  - `decide(stretchKey, attempt, decision)` - changes a record that exists,
    and only while it is of that attempt; never creates one.
  - `finished(stretchKeys)` - what is known of those that are finished.
  - `files(stretchKey)` - the splat and the picture, or null.
  - `close()` - finishes what was asked before, then lets the job go. After
    it every call answers "nothing" or `not-allowed`.
- `KeepOutcome`: `kept`; `storage-failed`; `superseded`, a newer attempt is
  kept already; `not-allowed`, the job is closed, the input is none that
  could be read back (an empty splat, a failed run, no stretch key), or an
  older record that nobody can read lies there.

## Invariants & assumptions

- **One queue per job,** reads included: no two writes overlap, and nothing
  is read half-way through one.
- **Splat, picture, record, then the old files are deleted.** Every write
  has a new file name and the record makes the stretch exist, so a crash
  after any step leaves the old stretch or the new one.
- **The clean-up runs once, first in the queue.** It deletes files of a
  stretch that has no record, or whose record can be read and does not name
  them; a stretch being written looks just like that. It leaves a damaged
  record's files, and files it does not know.
- **A damaged record's files stay** until a new record has replaced it.
- **A record that landed although the write reported an error counts as
  kept:** taking its files back would lose both attempts.
- **A number that is not finite is kept as unknown** (JSON has none); it
  does not cost the stretch.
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
late attempts, decisions, damaged, newer, older and unreadable records) and
`kept-stretches.property.test.ts` (random orders of keep, decide, close,
reopen and a crash at any step).
