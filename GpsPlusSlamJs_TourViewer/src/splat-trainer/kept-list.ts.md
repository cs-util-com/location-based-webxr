# kept-list.ts

## Purpose

The kept jobs without their recordings: what is there, one plan handed out
to be saved, a job deleted.

## Public API

- `listJobs(nav) -> KeptList` - one `KeptEntry` per plan, or `unavailable`
  when nothing can be kept here or the files could not be listed.
  - `planId: null` stands for whatever no plan names: finished
    stretches whose job record was damaged or replaced, or, in a job without
    any plan, whatever lies there, so that it can be seen and deleted.
  - `unreadable`: something of the entry could not be read, so more may be
    there than it says. Such stretches do not count as finished.
  - `state`: only a `free` job can be saved or deleted.
  - `bytes` is what the entry's stretches take; `jobBytes` what deleting the
    job frees. A stretch that two plans share counts in both.
- `handOut(nav, contentKey, planId, use) -> HandedOut<T>` - gives `use` the
  plan's finished stretches in order, and its walked line. `done` with what
  `use` resolved to, or `held`, `newer`, `missing`, `unavailable`. The plan's
  own `unreadable` says that a stretch or a picture may be missing in it.
  Rejects only with what `use` rejects with.
- `deleteJob(nav, contentKey) -> DeleteOutcome` - all plans together.
  `storage-failed` when something is left or may be; it can be asked again.

## Invariants & assumptions

- **A listing or a record that could not be read is never "no entries",
  "missing" or "deleted".**
- **A job with a record that cannot be read is not deleted:** it may be a
  newer page's. When the disk never gives that record again, only clearing
  the site's data in the browser frees the space.
- **`handOut` holds the job until `use` settles.** The files are read as
  they are used, so nobody may delete them meanwhile. `use` must have read
  them before it resolves.
- **The list takes no lock,** it only asks who holds one. A lock taken to
  look would turn away a tab opening that recording at that moment, which
  would then keep nothing for its whole run. What it says of a job in use
  may be out of date a moment later; the actions ask again.
- **A job with one newer record** is one entry with `state: "newer"` and is
  neither handed out nor deleted.
- **Deleting:** the stretches' records first, so that no stretch is listed
  whose splat is gone; the job's own last, and only when all else is gone,
  so that what is left keeps its name in the list.
- Stretches that no plan names may come from different cuts of the walk:
  their `index` can repeat, and they have no line.

## Example

```ts
const out = await handOut(navigator, e.contentKey, e.planId, (plan) =>
  saveAsZip(plan),
);
```

## Tests

`kept-stretches.test.ts`, "a plan", "records that cannot be used" and "the
list".
