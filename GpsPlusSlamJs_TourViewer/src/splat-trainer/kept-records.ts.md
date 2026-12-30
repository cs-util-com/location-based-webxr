# kept-records.ts

## Purpose

The two JSON records of a kept job, and the judgement of one read back:
may it be used, may it be replaced, or must it be left alone. Pure.

## Public API

- `RECORD_VERSION` - the version both records are written in.
- `JobRecord` - `{ version, name, census, plans }`. A `KeptPlan` is one way
  the walk was cut: `{ id, stretches, startedAt, line }`. The `line` is the
  package's `WalkedLine` (`src/splat-view/splat-package-format.ts`), or null:
  a file saved from the kept stretches can take it as it is.
- `StretchFacts` - what the page knows of a finished stretch: place, photo
  count, trainer, attempt, outcome, numbers, verdict, time, decision, and
  `madeBy` (the page's version and settings, for the log only).
- `StretchRecord` - the facts, plus the names and sizes of the two files.
- `judgeRecord(text, readers, own?) -> Judged<T>`, asked in this order:
  1. not a JSON object, or `version` is no whole number of 0 or more (1.5,
     "2", a number too large for JavaScript): `damaged`;
  2. a version above `own`: `newer`, whatever else the record holds;
  3. a version without a reader: `older`;
  4. fields missing or wrong by that version's rules: `damaged`; else `ok`.
- `isNumber`, `isPositive`, `isText`, `isFlag`, `oneOf`, `orNull`, `listOf`,
  `fileOf`, `shaped` - the checks of a field, for this and other records
  (`../splat-live/kept-run-format.ts`). `shaped` must be given every field.
- `JOB_READERS`, `STRETCH_READERS` - a reader per version, into today's
  form.

## Invariants & assumptions

- **`version` has the same name and place in every future format,** in both
  records. An older page knows a newer record by nothing else.
- **Raising the version:** raise it when a field changes its meaning or a
  new one is required, and keep a reader for the version left behind.
  Without one its records are `older`: kept on the disk, not used, not
  replaced.
- An optional field added without a new version survives an older page: the
  readers hand on fields they do not know.
- Every field is checked, since a stored file may be torn or edited.
- `metrics.positions` may be missing. When present it must be `recorded`
  or `corrected`, as checked by `kept-records.test.ts`.
- A job kept without `census.otherSizeFrames` reads
  as 0 and keeps its finished stretches; a wrong value is still `damaged`.

## Example

```ts
const read = judgeRecord(text, STRETCH_READERS);
if (read.kind === "ok") show(read.record.metrics);
```

## Tests

`kept-records.test.ts`: the order of the judgement, a newer record that
holds none of today's fields, an older version by its own rules, every
field missing or wrong, the fields that may be null, a job
without the count of photos of another size, and the line.
