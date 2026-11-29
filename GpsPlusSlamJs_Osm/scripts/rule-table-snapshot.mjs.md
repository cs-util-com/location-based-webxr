# `scripts/rule-table-snapshot.mjs`

## Purpose

Turns the published rule sheet into the snapshot module that ships in the
package (`src/rules/default-rules.ts`). Used by `import-rule-table.mjs`
(`pnpm run import:rule-table`).

The Google Sheet stays the maintained source of truth with every column; the
snapshot is what lands in the npm tarball, and a published version can never be
replaced, so the strip happens here, at generation.

## Public API

- `SHIPPED_EXCLUDED_COLUMNS`: the sheet columns that never ship, `Count`, `w`
  and `Description`.
- `serializeCsv(rows, { trailingNewline })`: rows back to RFC 4180 CSV with LF
  line endings, quoting only where needed.
- `stripColumns(csv, names)`: the CSV with the named header columns removed
  from every row.
- `toShippedCsv(csv)`: the exact transform the importer applies, the excluded
  columns removed and every row without an `id` dropped.
- `renderSnapshotModule({ csv, version, sourceUrl })`: the generated
  `default-rules.ts` source.

## Invariants and defensive measures

- **Parsed by the package's own reader** (`src/rules/csv.ts`), so the split
  matches what later reads the snapshot. Plain `node` loads the `.ts` import
  through its built-in type stripping.
- **A missing column throws.** A renamed sheet column would otherwise ship
  under its new name.
- **A header without `id` throws**, since every row would be dropped.
- **Nothing OSM-derived ships.** `Description` is OpenStreetMap wiki text,
  `w` its wiki-page marker and `Count` taginfo usage counts. The counts still
  decide which POI kinds get a model, so the importer projects them into the
  test-only `__test-fixtures__/poi-usage-counts.csv` (`poi-usage-counts.mjs`) instead.
- `serializeCsv(parseCsv(text))` reproduces a sheet export byte for byte, so a
  re-import changes only what it strips.

## Examples

```js
const shipped = toShippedCsv(csvFromSheet);
writeFileSync(out, renderSnapshotModule({ csv: shipped, version, sourceUrl }));
```

## Tests

- `rule-table-snapshot.test.mjs`: round-trip of the checked-in snapshot,
  quoting, the strip, both throws, the rendered module.
- `rule-table-snapshot.property.test.mjs`: `parseCsv` inverts `serializeCsv`
  for fields built from commas, quotes, CR and LF, and `stripColumns` removes
  exactly the named column.
- `src/rules/default-rules.test.ts` pins the result that ships.
