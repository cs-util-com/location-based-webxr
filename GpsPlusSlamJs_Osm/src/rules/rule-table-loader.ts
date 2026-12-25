/**
 * Loads the rule table: live CSV → last stored table → checked-in snapshot.
 *
 * THE PUBLISHED SHEET IS THE TRUTH: whoever edits a cell and reloads must see
 * the effect. So every load asks the sheet, and a valid table is used however
 * much it changed; the other two serve only when the sheet cannot be read. A
 * guard that refuses a large edit cannot tell it from a mistake, and once it
 * has refused, it refuses the same sheet on every later load. A change that
 * could be a mistake is named in a warning instead.
 *
 * @see rule-table-loader.ts.md
 */

import type { OsmBlobStore } from "../source/osm-blob-store.js";
import type { RuleTable } from "./rule-table.js";
import { parseRuleTable } from "./rule-table.js";
import {
  DEFAULT_RULE_TABLE_CSV,
  DEFAULT_RULE_TABLE_VERSION,
} from "./default-rules.js";

/** The published sheet, same URL the C# reference uses. */
export const RULE_TABLE_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWD-aZgPzMYThZhVNkUomlhjq88MU9XnumlmFw4nYiiHB0VavFAtVrWKWjbB-nrjCsXo--CoWZW47k/pub?gid=0&single=true&output=csv";

/**
 * Deadline for the live sheet fetch.
 *
 * **THIS FETCH IS ON AN APPLICATION'S COLD-START PATH**, which is the whole
 * reason it is bounded. In the OSM demo it is awaited inside the worker's
 * `init`, which the main thread awaits before it builds anything. Until 2026-09-21
 * it was a bare `await fetchImpl(url)`: a `docs.google.com` that accepted the
 * connection and then went quiet stalled the entire app for whatever the OS
 * timeout happened to be, with no error anywhere. That is the same defect the
 * Overpass transport deadline closed a day earlier, in a place nobody had
 * looked.
 *
 * **The trade is one-sided, which is why a flat constant is honest here rather
 * than a tuned one.** Expiring costs a degradation to tier 2 or 3 - a cached or
 * checked-in table, of tuning data that moves on a scale of months, announced
 * through `degradedBecause`. Not expiring costs the user the whole application.
 * Every value from a couple of seconds to ~15 s gives the same verdict; within
 * that range the choice only trades a rare unnecessary degradation against a
 * rare long stall, and 8 s sits far enough above a normal sheet fetch that the
 * happy path never sees it.
 *
 * Spelled `AbortSignal.timeout`, so the request is genuinely cancelled rather
 * than merely stopped being waited for - an abandoned socket still holds a
 * connection and still finishes downloading.
 *
 * **It is a TOTAL deadline, not a headers deadline**, and that distinction is
 * the whole point: the signal goes to `fetch`, and the spec makes an abort
 * error the response's body stream too, so a server that sends headers
 * promptly and then stalls the body is covered as well. That rests on platform
 * behaviour rather than on anything in this file, which is why it is written
 * down here instead of asserted in a test that would only exercise its own
 * mock.
 */
export const DEFAULT_FETCH_TIMEOUT_MS = 8_000;

/** So many cells or rows are named in a warning; the table has them all. */
const MAX_NAMED = 5;
/** A cell can hold a whole note, of which the start is enough to find it. */
const MAX_NAMED_TEXT = 40;

const CACHE_KEY = "rules/v1/table.csv";

/** Above this share of changed rules the change is worth a warning. */
const LARGE_CHANGE = 1 / 3;

export interface RuleTableLoaderOptions {
  readonly fetchImpl?: typeof fetch;
  readonly store?: OsmBlobStore;
  readonly now?: () => number;
  readonly url?: string;
  /**
   * Deadline for the live fetch. Defaults to {@link DEFAULT_FETCH_TIMEOUT_MS};
   * pass `undefined` explicitly only for a caller that genuinely wants to wait
   * forever, and read that constant's rationale before you do.
   */
  readonly timeoutMs?: number;
  /** Diagnostics sink. Defaults to `console.warn`. */
  readonly onWarn?: (message: string) => void;
}

export interface LoadedRuleTable {
  readonly table: RuleTable;
  /** Which tier produced it — surfaced so an app can show provenance. */
  readonly tier: "live" | "cache" | "snapshot";
  /** Why a higher tier was not used, when one was skipped. */
  readonly degradedBecause?: string;
}

/**
 * Default diagnostics sink.
 *
 * A library should not decide how an app logs, but silence is worse: every
 * degradation this module performs is invisible in its return value alone, and
 * "why are my scores the old ones?" has to be answerable. Consumers override via
 * `onWarn`.
 */
/* eslint-disable-next-line no-console */
const defaultWarn = (message: string): void => console.warn(message);

/**
 * The checked-in snapshot, always available and never failing.
 *
 * Exists so that (a) tests are deterministic and offline, and (b) a first run
 * with no network still produces sensible results rather than an empty index
 * that looks like unmapped ground.
 */
export function snapshotRuleTable(now = 0): RuleTable {
  return parseRuleTable(DEFAULT_RULE_TABLE_CSV, {
    source: "snapshot",
    fetchedAt: now,
    version: DEFAULT_RULE_TABLE_VERSION,
  });
}

/**
 * Loads the best available table.
 *
 * **Never throws.** A rule table that fails to load must degrade, because the
 * alternative is an app with no affordance data at all — and the snapshot is
 * always there. Every degradation is reported through `onWarn` and named in
 * `degradedBecause`, so "why are my scores the old ones?" is answerable. What
 * the chosen table says but the parser could not use is warned of as well.
 */
export async function loadRuleTable(
  options: RuleTableLoaderOptions = {},
): Promise<LoadedRuleTable> {
  const warn = options.onWarn ?? defaultWarn;
  const loaded = await loadBestTable(options, warn);
  const { refusedCells, skipped } = loaded.table;
  warnOf(
    "could not read %n cell(s), taken as blank",
    refusedCells.map(
      ({ row, column, text }) =>
        `${row}/${column} ${JSON.stringify(text.slice(0, MAX_NAMED_TEXT))}`,
    ),
    warn,
  );
  warnOf(
    "%n row(s) or column(s) left out",
    skipped
      .filter(({ ordinary }) => ordinary !== true)
      .map(({ id, reason }) => `${id} (${reason})`),
    warn,
  );
  return loaded;
}

/** One warning about several places in the table, with the first few named. */
function warnOf(
  what: string,
  places: readonly string[],
  warn: (message: string) => void,
): void {
  if (places.length === 0) return;
  const more = places.length > MAX_NAMED ? ", ..." : "";
  warn(
    `Rule table: ${what.replace("%n", String(places.length))}: ${places.slice(0, MAX_NAMED).join(", ")}${more}`,
  );
}

async function loadBestTable(
  options: RuleTableLoaderOptions,
  warn: (message: string) => void,
): Promise<LoadedRuleTable> {
  const now = options.now ?? Date.now;
  const [live, stored] = await Promise.all([
    fetchLive(options, now, warn),
    readCache(options, warn),
  ]);

  if (live !== undefined) {
    warnOfChanges(live.table, stored, warn);
    await writeCache(options, live.csv, now, warn);
    return { table: live.table, tier: "live" };
  }

  // The last stored table beats the snapshot, however old: it is at least a
  // table someone chose, and OSM tuning moves on a scale of months.
  if (stored !== undefined) {
    return {
      table: stored,
      tier: "cache",
      degradedBecause: "live fetch failed",
    };
  }

  return {
    table: snapshotRuleTable(now()),
    tier: "snapshot",
    degradedBecause: "live fetch failed and no cache",
  };
}

/**
 * Names what could be a mistake in a sheet that is used all the same.
 *
 * A vanished category: some app scores on it and gets the multiplicative
 * identity for everything from now on, which looks like unmapped ground. On a
 * first load it is compared with the shipped snapshot.
 *
 * A large share of changed rules: only against the stored table. The snapshot
 * ages, so against it this would be said on every first load.
 */
function warnOfChanges(
  live: RuleTable,
  stored: RuleTable | undefined,
  warn: (message: string) => void,
): void {
  const gone = (stored ?? snapshotRuleTable()).categories.filter(
    (category) => !live.categories.includes(category),
  );
  if (gone.length > 0) {
    warn(
      `Rule table: the sheet no longer has the categories ${gone.join(", ")}`,
    );
  }

  if (stored === undefined) return;
  const ids = Object.keys(stored.rules);
  const changed = ids.filter(
    (id) => !sameValues(stored.rules[id]!, live.rules[id]),
  ).length;
  if (changed > ids.length * LARGE_CHANGE) {
    warn(
      `Rule table: ${changed} of ${ids.length} rules changed since the last load`,
    );
  }
}

function sameValues(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>> | undefined,
): boolean {
  if (b === undefined) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

async function fetchLive(
  options: RuleTableLoaderOptions,
  now: () => number,
  warn: (message: string) => void,
): Promise<{ table: RuleTable; csv: string } | undefined> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
  if (fetchImpl === undefined) return undefined;
  const url = options.url ?? RULE_TABLE_CSV_URL;
  const timeoutMs = Object.hasOwn(options, "timeoutMs")
    ? options.timeoutMs
    : DEFAULT_FETCH_TIMEOUT_MS;
  try {
    const response = await fetchImpl(url, {
      // The sheet is served with `max-age=300`: without this the browser hides
      // an edit for five minutes.
      cache: "no-cache",
      // An expiry lands in the catch below and degrades exactly like any other
      // failed fetch, which is why this needs no branch of its own.
      signal:
        timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      warn(`Rule table fetch returned ${response.status}`);
      return undefined;
    }
    const csv = await response.text();
    const table = parseRuleTable(csv, { source: url, fetchedAt: now() });
    return { table, csv };
  } catch (error) {
    // Downgraded, never thrown: an offline first run must still produce a
    // working table.
    warn(`Rule table fetch failed: ${String(error)}`);
    return undefined;
  }
}

async function readCache(
  options: RuleTableLoaderOptions,
  warn: (message: string) => void,
): Promise<RuleTable | undefined> {
  if (options.store === undefined) return undefined;
  try {
    const raw = await options.store.get(CACHE_KEY);
    if (raw === undefined) return undefined;
    const envelope = JSON.parse(raw) as { fetchedAt?: number; csv?: string };
    if (typeof envelope.csv !== "string") return undefined;
    return parseRuleTable(envelope.csv, {
      source: "cache",
      fetchedAt: envelope.fetchedAt ?? 0,
    });
  } catch (error) {
    // A corrupt entry is not fatal: the sheet is asked anyway.
    warn(`Rule table cache unreadable: ${String(error)}`);
    return undefined;
  }
}

async function writeCache(
  options: RuleTableLoaderOptions,
  csv: string,
  now: () => number,
  warn: (message: string) => void,
): Promise<void> {
  if (options.store === undefined) return;
  try {
    // The injected clock, so a stored table's date has the time base of every
    // other `fetchedAt`.
    await options.store.put(
      CACHE_KEY,
      JSON.stringify({ fetchedAt: now(), csv }),
    );
  } catch (error) {
    // A read-only or full store must not break loading.
    warn(`Rule table cache write failed: ${String(error)}`);
  }
}
