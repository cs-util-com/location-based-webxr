# `rules/rule-table.ts`

## Purpose

The `RuleTable` type, its CSV parser and its validation. The policy layer the
scoring engine consumes; contains no scoring logic itself.

## Public API

- `parseRuleTable(csv, { source, fetchedAt, version? }): RuleTable` — **throws**
  without an `id` column (this is not the rule sheet) or without a numeric
  category.
- `ruleValue(table, key, category): number` — `1` (the identity) when unknown.
- `thresholdFor(table, category): number`
- `ruleTableKeys(table): readonly string[]`
- `DEFAULT_THRESHOLD = 1`

`RuleTable`: `version`, `source`, `fetchedAt`, `categories`, `thresholds`,
`rules`, `keys`, `skipped`, `refusedCells`.

`RefusedCell`: `{ row, column, text }`, the id of the row, the name of the
column, and the text as written.

## Invariants & assumptions

- **Categories are DISCOVERED, never hardcoded.** A column is a category iff it
  is not blacklisted and at least one row gives it a numeric value. This is what
  lets the sheet grow a category with no code change — the live-tuning loop the
  design keeps.
  - `Count` is blacklisted **by name** rather than left to the numeric test. It
    is not numeric today (`"6 109 792\n30.12%"`), but a formatting change could
    make it parse, and a usage-count column silently becoming a scoring category
    would produce enormous meaningless scores.
- **Absent is NOT zero.** Zero is a hard veto that short-circuits scoring, so
  reading a blank cell as zero would veto on every unfilled cell in a
  deliberately sparse sheet — the most destructive misreading available here.
  `toNumber` is therefore strict, not `Number(x)` (which maps `""` and `" "` to
  `0`).
- **One comma between digits is a decimal comma:** `0,7` reads as 0.7, the same
  as `0.7`, because a spreadsheet with a German number format exports it that
  way. This holds for thresholds and category discovery too.
  - Thousands separators are not a case in this table, which holds small
    multipliers: `1,000` reads as 1.
  - Any other use of a comma (`1,2,3`, `1.000,5`, `0,`) is not a number, so the
    cell means "no rule", and it is reported in `refusedCells`.
- **A cell with text but no readable number is reported, never guessed.**
  `1.000,5`, `50%` or `1,5E-3` count as blank, which alone would look like "no
  rule here". `refusedCells` names each one, also in the `__threshold__` row,
  where the default then stays. The scores do not depend on the report.
  - A blank cell is not reported.
  - A row without any readable cell is in `skipped` as well, with the reason
    for a row that scores nothing.
  - Not covered: a column in which no cell at all is a number. It is no
    category, and cannot be told from a column of remarks; `skipped` names
    it. The cells of a row without an id or with a wrong field count are not
    looked at either; such a row is in `skipped`.
- **`keys` comes from the sheet's own `Key` column, never from splitting the rule
  id.** "Split on the first underscore" would assume that an OSM _value_ may
  contain underscores (`surface_fine_gravel`). True but incomplete: an OSM _key_
  may too — `man_made`, `public_transport`, `leaf_type`, `drinking_water`,
  `recycling_type`, `artwork_type` — and a first-underscore split turns those
  into `man`, `public`, `leaf`, `drinking`, which match nothing in Overpass and
  drop their elements silently. **No split gets both cases right**, which is why
  the explicit column wins.
- **What became no rule is in `skipped`, never dropped in silence.** `ordinary`
  marks the rows nobody meant as a rule: spacers and notes without an id (8 on
  the live sheet) and tags that are only documented (**253**). The others were
  left out: a row whose field count disagrees with the header, a row with
  scores but no id, an id that stands twice, a category column that stands
  twice, a column of text without a number.
- **Of two rows with one id, or two columns with one name, the last counts.**
- **Only the `id` cell decides which tag a row scores.** `Key` feeds the
  Overpass filter, `Value` is not read.
- **Any length of a column name will do**: the sheet decides what a category is.
- **The live sheet has 721 rows with ids but only 468 SCORING rules.** The "721
  rules" figure quoted throughout this project's docs counts documentation rows
  too. Pinned by test so the discrepancy cannot be mistaken for a parser bug.
- Per-category thresholds close `OsmToStoreConnectorV2.cs:151`'s open TODO. A
  `__threshold__` row declares them; absent ones default to `1` — the identity,
  and the only defensible default, since higher silently hides regions and lower
  makes every unmapped cell one.

## Examples

```ts
const table = parseRuleTable(csv, { source: url, fetchedAt: Date.now() });
ruleValue(table, "surface_sand", "walkable"); // 5
ruleValue(table, "unknown_tag", "walkable"); // 1 — the identity
```

## Tests

`rule-table.test.ts` — the C# oracle values and the beach = 5 × 7 = 35 product;
category discovery including a new column and the blacklist; absent-vs-zero in
three forms; the decimal comma and the cells that stay "no rule"; thresholds;
every kind of refused row; the report of refused cells; and `ruleTableKeys` on
underscore-containing keys.

`../score/affordance-scorer.test.ts`: the bundled quarry row, written `0,7`,
scores 0.7 in every category.

`key-filter-coverage.test.ts` — measures how much of the table the shipped
Overpass key filter reaches (reported, not thresholded), and asserts the
invariant that actually matters: no fixture element the filter drops would have
scored anything but the identity.
