# kept-stretches.ts

## Purpose

Keeps the finished stretches of a training run in the browser's own
storage, so that a crash or a reload costs only the stretch in training.
This is the one door; the parts are `kept-job.ts` (the open recording),
`kept-list.ts` (all jobs, without recordings), `kept-lock.ts`,
`kept-files.ts`, `kept-records.ts` and `kept-keys.ts`.

**Nothing uses it yet.** The trainer page still holds its finished stretches
in memory only.

## Public API

- `keptStretches(nav, now?) -> KeptStretches`; `nav` is `navigator` in the
  page.
  - `open(contentKey)` - `kept-job.ts`.
  - `list()`, `handOut(contentKey, planId, use)`, `remove(contentKey)` -
    `kept-list.ts`.

No call throws for trouble with the storage: each says what happened.
`handOut` passes on an error of the caller's own `use`.

## What a page must do before it may use this

- **Open the job right after the recording is read** and close it before it
  lets the recording go; wait for `close` before it shows the list. A page
  that lists while it has a job open sees its own job as `held`.
- **On `newer`, train nothing for that recording** and ask for a reload:
  this page is out of date.
- **On `held` or `unavailable`, say that nothing is kept,** and train on.
- **Register the plan when training starts,** before the first `keep`, and
  again after a `storage-failed`. Stretches kept without a plan are not
  lost, but are listed as "other" ones, without a line.
- **Take the stretch key from the photos the stretch trains on,** in the
  order of training.
- **Count attempts on from the kept one.** A restored stretch trained again
  is attempt `kept + 1`; one that starts at 1 again is dropped as
  `superseded`.
- **Hand over the walked line in the frame of the splats,** broken where
  the tracking broke. The store cannot check the frame.
- **Keep the splats in memory until saved.** A `keep` can fail, and a blob
  got from `files` cannot be read any more once a newer attempt replaced it.
- **Offer the list also where the page cannot train.** After a crash of the
  graphics card the browser may refuse it until a restart, and saving needs
  neither the card nor the recording.
- **Show each write's failure once.** The next stretch tries again.
- Asking the browser not to clear the storage happens with the first file
  written (`draft-store-root.ts`); it may refuse.

## Privacy

Everything stays in the browser. The job's record holds the recording's
file name: a log meant to be shared must not contain it, nor the keys.

## Example

```ts
const kept = keptStretches(navigator);
const opened = await kept.open(inputs.fingerprint.contentKey);
if (opened.kind === "open") {
  await opened.job.registerPlan({ name, census, stretches, line });
  await opened.job.keep(stretches[0], { ply, look, facts });
}
```

## Tests

- `kept-stretches.test.ts` and `kept-stretches.property.test.ts`, on the
  framework's in-memory file system with every single disk step able to
  fail or to end the tab (`src/test-support/kept-stretches-bed.ts`).
- `playwright-tests/splat-kept-stretches.spec.js`: real storage and locks,
  two tabs and a reload, without the page.
