# `rules/rule-table-loader.ts`

## Purpose

Loads the rule table: the live CSV, else the last stored table, else the
checked-in snapshot.

## Public API

- `loadRuleTable(options?): Promise<LoadedRuleTable>` — **never throws**.
- `snapshotRuleTable(now?): RuleTable`
- `RULE_TABLE_CSV_URL`, `DEFAULT_FETCH_TIMEOUT_MS` (8 s)

`LoadedRuleTable`: `{ table, tier, degradedBecause? }`.

## Invariants & assumptions

- **Loading never throws.** An app with a stale table works; an app with no table
  has no affordance data at all, and the snapshot is always present. Every
  degradation is reported through `onWarn` **and** named in `degradedBecause`, so
  "why are my scores the old ones?" is answerable from the return value.
- **Every load asks the sheet**, with `cache: "no-cache"`: it is served with
  `max-age=300`, and the browser would hide an edit for five minutes. The
  published sheet is the truth, and whoever edits a cell and reloads must see
  the effect. The stored table and the snapshot serve only when the sheet
  cannot be read or is late.
  - Not in our hands: how soon after an edit the publisher renews the CSV.
- **A valid table is used however much it changed.** Only what is not our table
  is refused: no CSV, no `id` column (a login page), no category. A guard
  against large edits cannot tell one from a mistake, and once it refuses a
  sheet it refuses it on every later load, since the refused table never
  becomes the one it compares with.
- **What could be a mistake is a warning** through `onWarn`, never a
  degradation, so `degradedBecause` stays as it is. The first five places are
  named, the table has them all:
  - unreadable cells (`table.refusedCells`) and rows or columns left out
    (`table.skipped` without the `ordinary` ones), whichever tier the table
    came from;
  - categories the sheet no longer has, against the stored table, on a first
    load against the snapshot;
  - more than a third of the rules changed, against the stored table only: the
    snapshot ages, and against it this would be said on every first load.
- **The live fetch is BOUNDED, because it sits on an application's cold-start
  path.** In the OSM demo it is awaited inside the worker's `init`, which the
  main thread awaits before it builds anything. Until 2026-09-21 it was a
  bare `await fetchImpl(url)`: a `docs.google.com` that accepted the connection
  and then went quiet stalled the whole app for whatever the OS timeout happened
  to be, with no error anywhere. The deadline is `AbortSignal.timeout`, so the
  request is genuinely cancelled rather than merely abandoned, and an expiry is
  caught by the same `catch` as any other failed fetch - it degrades to tier 2
  or 3 and says so in `degradedBecause`. `timeoutMs: undefined` opts out, for a
  caller that really does want to wait forever.
  - **Why a flat constant rather than a tuned one:** the trade is one-sided.
    Expiring costs a cached or checked-in table of tuning data that moves on a
    scale of months; not expiring costs the user the entire application. Every
    value from ~2 s to ~15 s gives the same verdict, so the choice within that
    range only trades a rare unnecessary degradation against a rare long stall.
- **`writeCache` uses the injected clock**, so a stored table's date has the
  time base of every other `fetchedAt`.
- The snapshot is stored as **raw CSV**, not a pre-parsed object, so every test
  that uses it exercises the parser.

## Examples

```ts
const { table, tier, degradedBecause } = await loadRuleTable({ store });
if (tier !== "live") console.info(`rules from ${tier}: ${degradedBecause}`);
```

## Tests

`rule-table-loader.test.ts` — the snapshot's shape and every C#-pinned value; the
live tier and its store; an edit that shows on the next load; no answer from
the browser's cache; the stored table as fallback;
degradation on five distinct failure shapes (network error, HTTP error,
login page, empty body, truncated field); corrupt cache and read-only store; the
warnings about unreadable cells and left-out rows; and a valid table used however
much it changed, with what is named then.
