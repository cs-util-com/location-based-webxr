# kept-records.ts

## Purpose

The checks a stored record is read back with, and the judgement of one: may it be
used, may it be replaced, or must it be left alone. Pure. The records themselves are
the live page's (`../splat-live/kept-run-format.ts`).

## Public API

- `judgeRecord(text, readers, own) -> Judged<T>`, asked in this order:
  1. not a JSON object, or `version` is no whole number of 0 or more (1.5,
     "2", a number too large for JavaScript): `damaged`;
  2. a version above `own`: `newer`, whatever else the record holds;
  3. a version without a reader: `older`;
  4. fields missing or wrong by that version's rules: `damaged`; else `ok`.
- `Readers<T>` - a reader per version, into today's form.
- `isNumber`, `isPositive`, `isText`, `isFlag`, `oneOf`, `orNull`, `listOf`,
  `fileOf`, `shaped` - the checks of a field. `shaped` must be given every field.

## Invariants & assumptions

- **`version` has the same name and place in every future format.** An older page
  knows a newer record by nothing else.
- **Raising a version:** when a field changes its meaning or a
  new one is required, with a reader kept for the version left behind.
  Without one its records are `older`: kept on the disk, not used, not
  replaced.
- An optional field added without a new version survives an older page: the
  readers hand on fields they do not know.
- Every field is checked, since a stored file may be torn or edited.

## Example

```ts
const read = judgeRecord(text, RUN_READERS, RUN_VERSION);
if (read.kind === "ok") show(read.record);
```

## Tests

`kept-records.test.ts`: the order of the judgement, a newer record that
holds none of today's fields, an older version by its own rules, and every
field missing or wrong.
