# `scripts/poi-usage-counts.mjs`

## Purpose

Projects the rule sheet's `Count` column (worldwide usage per tag, from
taginfo) into `scripts/__test-fixtures__/poi-usage-counts.csv`. Used by
`import-rule-table.mjs` (`pnpm run import:rule-table`), which writes that file
alongside the shipped snapshot.

The counts decide which POI kinds get their own 3D model: the
`POI_MODEL_LIMIT` (50) most common kinds of the keys a POI marker is placed for
(`POI_KEYS` in `src/mesh/poi.ts`). They are OSM-derived, so they stay out of the
published package: `files` in `package.json` lists only `dist` and `LICENSE`,
and the shipped snapshot drops `Count` (`rule-table-snapshot.mjs`).

## Public API

- `parseUsageCount(raw): number | undefined`: the leading integer of a sheet
  `Count` cell such as `"6 109 792\n30.12%"`.
- `toUsageCountsCsv(csv): string`: `Key,Value,Count` for every sheet row with an
  `id` and a readable count, the count as a plain integer, LF line endings.

## Invariants and defensive measures

- **Only the first line of a count is read**, with all whitespace removed
  (the `\s` class covers the non-breaking and thin spaces spreadsheet exports
  use). `Number` gives `NaN` for the sheet's format, and reading the
  percentage line as digits would rank a rare tag at 3012.
- **A missing `id`, `Key`, `Value` or `Count` column throws**, so a renamed
  sheet column fails the import instead of writing an empty counts file.
- **Every key's rows are kept**, not only the POI keys. Then a change to which
  keys get a marker also re-ranks, and the model check notices.
- **The model set is committed, not derived at runtime.** The sheet is publicly
  editable; a runtime ranking would let a sheet edit orphan a model or ask for
  one that was never written. A re-import that moves a kind across the fifty
  fails `poi-usage-counts.test.mjs` until the models follow.

## Examples

```js
writeFileSync(countsPath, toUsageCountsCsv(csvFromSheet));
```

## Tests

`poi-usage-counts.test.mjs`: the registry in `src/mesh/poi-models.ts` equals
the top fifty of a ranking of the committed counts (eligible keys only, `no`
and empty values skipped, first duplicate wins, ties broken on the kind), the
count parser on the sheet's real format and on non-counts, and the projection
and its throw.
