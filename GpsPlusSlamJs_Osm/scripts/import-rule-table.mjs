/**
 * Regenerates `src/rules/default-rules.ts` from the published Google Sheet.
 *
 * Run with `pnpm run import:rule-table`. Deliberately manual: the snapshot is a
 * checked-in artefact, and its whole purpose is to be a version someone chose
 * and reviewed rather than whatever the sheet happened to say at build time.
 *
 * Emits a `.ts` module, not JSON: an ESM JSON import needs import attributes,
 * which need `module: nodenext`, and this package targets ES2022. Same reason
 * `polygon-features.ts` is a module.
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { toUsageCountsCsv } from "./poi-usage-counts.mjs";
import {
  renderSnapshotModule,
  SHIPPED_EXCLUDED_COLUMNS,
  toShippedCsv,
} from "./rule-table-snapshot.mjs";

const CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWD-aZgPzMYThZhVNkUomlhjq88MU9XnumlmFw4nYiiHB0VavFAtVrWKWjbB-nrjCsXo--CoWZW47k/pub?gid=0&single=true&output=csv";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "src", "rules", "default-rules.ts");
// Test-only, outside the published files: the usage counts that decide which
// POI kinds get a model (see poi-usage-counts.mjs).
const COUNTS_OUT = join(HERE, "__test-fixtures__", "poi-usage-counts.csv");

const response = await fetch(CSV_URL, {
  headers: { "User-Agent": "osm-h3 import-rule-table" },
});
if (!response.ok) {
  console.error(`Fetch failed: ${response.status} ${response.statusText}`);
  process.exit(1);
}
const csv = (await response.text()).replace(/\r\n?/g, "\n");

// Sanity checks before overwriting a checked-in file. The failure this guards
// against is committing a Google login page as the rule table: it is valid text,
// it contains commas, and it would silently score every cell at the identity.
const lines = csv.split("\n");
const header = lines[0] ?? "";
if (!header.startsWith("id,")) {
  console.error(
    `Refusing to write: first line does not look like the sheet header.\nGot: ${header.slice(0, 200)}`,
  );
  process.exit(1);
}
if (csv.length < 10_000) {
  console.error(
    `Refusing to write: response is only ${csv.length} bytes, far below the expected ~98 KB.`,
  );
  process.exit(1);
}

const version = new Date().toISOString().slice(0, 10);
// Stripped HERE, at generation: the sheet keeps every column, the shipped
// snapshot only the ones the package needs.
const shipped = toShippedCsv(csv);
const counts = toUsageCountsCsv(csv);

writeFileSync(
  OUT,
  renderSnapshotModule({ csv: shipped, version, sourceUrl: CSV_URL }),
  "utf8",
);
writeFileSync(COUNTS_OUT, counts, "utf8");
console.log(
  `Wrote ${OUT}\n  ${shipped.length} bytes (sheet: ${csv.length}), version ${version}, dropped ${SHIPPED_EXCLUDED_COLUMNS.join(", ")}`,
);
console.log(
  `Wrote ${COUNTS_OUT}\n  ${counts.length} bytes; run the tests to see whether the POI model set still matches`,
);
