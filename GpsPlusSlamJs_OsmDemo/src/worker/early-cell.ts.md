# `worker/early-cell.ts`

## Purpose

Fetches the user's own map cell while the worker still waits for the rule
sheet, so that this wait does not come on top of the download.

## Public API

- `startEarlyCell(source, cell, taken): OsmDataSource`: asks `source` for
  `cell` at once. The returned source hands that request to the first caller
  who wants the cell and passes everything else on.
  - `taken(running)` is called when it is handed over; `running` says whether
    the request had not ended yet.

## Invariants & assumptions

- **One request.** The first caller gets the early one, running or ended. After
  that every request goes to `source`, also after a refusal.
- **A caller that gives up stops the download**, as with a request of its own.
- **A cell that was there first reports no waiting time**: the caller sums
  these times into its own fetch stage. `servedBy` and `attempts` stay.
- A refusal nobody has taken yet is not an unhandled rejection.

## Examples

```ts
const source = startEarlyCell(tiles, toFetchTile(cellAt(start)), (running) => {
  if (running) sayDownloading();
});
const { table } = await loadRuleTable({ store });
const pipeline = new DemoPipeline({ source, table });
```

## Tests

`early-cell.test.ts`: one request for both, no waiting time for an ended one,
only the first request and only this cell, stopping, a refusal.
`playwright-tests/data-and-caching.spec.js`: the worker asks for the cell while
the sheet is held back.
