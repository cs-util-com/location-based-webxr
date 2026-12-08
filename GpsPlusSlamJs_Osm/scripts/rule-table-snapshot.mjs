/**
 * Turns the published rule sheet into the snapshot module that ships in the
 * package (`src/rules/default-rules.ts`).
 *
 * The sheet is the maintained source of truth and keeps every column. The
 * snapshot is what ends up inside the npm tarball, and a published version can
 * never be replaced, so it carries only what the package needs: the columns in
 * {@link SHIPPED_EXCLUDED_COLUMNS} are stripped here, at generation, rather than
 * by hand in the generated file.
 *
 * Imports the package's own CSV reader so the snapshot is split by exactly the
 * parser that later reads it.
 *
 * @see rule-table-snapshot.mjs.md
 */

import { parseCsv } from "../src/rules/csv.ts";

/**
 * Sheet columns that never ship.
 *
 * `Description` holds tag descriptions copied from the OpenStreetMap wiki,
 * which is licensed CC BY-SA, and `w` marks which tags have a wiki page. No
 * code reads either (the parser only blacklists the names so they cannot
 * become categories).
 *
 * `Count` holds worldwide usage per tag, from taginfo. It only decides which
 * POI kinds get a 3D model: the importer projects it into the test-only
 * `scripts/__test-fixtures__/poi-usage-counts.csv` (see `poi-usage-counts.mjs`), where a test
 * checks the model registry against it, so nothing in the package reads it.
 */
export const SHIPPED_EXCLUDED_COLUMNS = Object.freeze([
  "Count",
  "w",
  "Description",
]);

/** One CSV field, quoted only when RFC 4180 requires it. */
function serializeField(field) {
  return /[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
}

/**
 * Rows back to CSV text, LF line endings.
 *
 * `trailingNewline` restores the final line break `parseCsv` does not report as
 * a row, so `serializeCsv(parseCsv(text))` reproduces a sheet export exactly.
 */
export function serializeCsv(rows, { trailingNewline = true } = {}) {
  if (!Array.isArray(rows)) throw new TypeError("serializeCsv expects rows");
  const body = rows.map((row) => row.map(serializeField).join(",")).join("\n");
  return trailingNewline && rows.length > 0 ? `${body}\n` : body;
}

/**
 * The CSV with the named header columns removed from every row.
 *
 * Throws when a named column is absent: a renamed sheet column would otherwise
 * ship silently under its new name, which is the one outcome this exists to
 * prevent.
 */
export function stripColumns(csv, names) {
  if (typeof csv !== "string") throw new TypeError("stripColumns expects CSV");
  const rows = parseCsv(csv);
  const header = rows[0] ?? [];
  const drop = new Set();
  for (const name of names) {
    const index = header.indexOf(name);
    if (index < 0) {
      throw new Error(
        `Column ${JSON.stringify(name)} not in the sheet header; refusing to guess which column now holds it`,
      );
    }
    drop.add(index);
  }
  const kept = rows.map((row) => row.filter((_, i) => !drop.has(i)));
  return serializeCsv(kept, { trailingNewline: csv.endsWith("\n") });
}

/**
 * The sheet as it ships: {@link SHIPPED_EXCLUDED_COLUMNS} removed, and every row
 * without an `id` dropped.
 *
 * Rows without an id are never rules (the parser skips them); on the sheet they
 * are spacers and a stray paste of tag-usage statistics below the table, so
 * they carry nothing the package needs.
 */
export function toShippedCsv(csv) {
  const [header = [], ...rows] = parseCsv(
    stripColumns(csv, SHIPPED_EXCLUDED_COLUMNS),
  );
  const id = header.indexOf("id");
  if (id < 0) throw new Error("Sheet header has no id column");
  const kept = rows.filter((row) => (row[id] ?? "").trim() !== "");
  return serializeCsv([header, ...kept], {
    trailingNewline: csv.endsWith("\n"),
  });
}

/** The generated `default-rules.ts` source for an already-stripped CSV. */
export function renderSnapshotModule({ csv, version, sourceUrl }) {
  const rowEstimate = csv
    .split("\n")
    .filter((line) => /^[a-z][a-z0-9_:]*_/.test(line)).length;
  return `/**
 * Checked-in snapshot of the published affordance rule sheet.
 *
 * GENERATED: do not hand-edit. Regenerate with \`pnpm run import:rule-table\`.
 *
 * Source: ${sourceUrl}
 * Captured: ${version}
 * Bytes: ${csv.length}
 * Rule-looking rows: ~${rowEstimate}
 * Columns not shipped: ${SHIPPED_EXCLUDED_COLUMNS.join(", ")}
 *
 * **Why this file exists.** The rule table is fetched at runtime by design
 * (so the table can be tuned live), which makes it a live, unversioned,
 * externally-editable network dependency. This snapshot is the floor under
 * that: tests are deterministic and offline, a first run with no network still
 * produces sensible results, and \`checkDrift\` has something to compare a
 * fetched table against.
 *
 * It is **vendored data, not a dependency**: a table we own and version, which
 * is categorically different from executing someone else's code.
 *
 * Stored as raw CSV rather than a pre-parsed object on purpose: the parser is
 * then exercised by every test that uses the snapshot, so a parser regression
 * cannot hide behind pre-digested data.
 */

/** ISO date on which the snapshot was captured. */
export const DEFAULT_RULE_TABLE_VERSION = ${JSON.stringify(version)};

/**
 * The published sheet as CSV, minus the columns that never ship (see
 * \`scripts/rule-table-snapshot.mjs\`).
 */
export const DEFAULT_RULE_TABLE_CSV = ${JSON.stringify(csv)};
`;
}
