# `prefill-cells.mjs`

## Purpose

Fills the tile store (`GpsPlusSlamJs_OsmTiles`) with the cells of our example places (the map demo's picker
and a few more), so their first visitor already finds them. Run by hand.

## Usage

```bash
pnpm run prefill          # lists each cell as stored or missing; asks nothing
pnpm run prefill --fill   # then asks for the missing ones, one a minute
pnpm run prefill --print-cells  # the example cells in one line; asks nothing
```

- `--max=<n>` (100) - the most cells one run asks for. With 117 missing
  example cells the summary reports 17 never asked.
- `--base=<url>` - another store, e.g. a local one.

## Public API

- `--print-cells` feeds `--cells` of the tile store's `tiles:repack`. It says
  nothing about what is stored.
- `EXAMPLE_PLACES` - the picker's places and four more.
- `cellsOf(places)` - their cells and six neighbours each, every cell once, all
  centres first.
- `prefill({ base, places, fill, max, pause, log })` - the run; returns
  `{ missing, failed }`: the cells still missing and the failed requests
  (`{ cell, label, error }`).

## Invariants & assumptions

- **It has no way around the store's bounds.** An ask is the GET an app sends,
  with an app's `Origin`; the store's daily cap, limit, backlog and back-off
  apply. The listing uses `HEAD`, which never queues anything.
- **A failed request does not end the run.** The others are still listed and
  asked for. The script lists failures before the final missing count and exits with code 1.
  After a failed ask the run pauses as well.
- **One ask a minute**, about the time one fill takes, so the queue stays short
  and a visitor's own cell is not held up behind it. All example cells together
  take about two hours.
- A fill needs one to five upstream requests, so 100 cells can use a third of
  the daily cap (300) or, on a bad day, all of it; then visitors' cells wait
  for the next UTC day too.
- A cell still missing at the end met busy servers (the store tries again for
  about an hour by itself), the daily cap, a full backlog or the run limit. Run it again later. Stored cells cost
  one `HEAD` each.

## Tests

`prefill-cells.test.mjs`: the line of `--print-cells`, the order and uniqueness of the cells, and runs
against a small local server: listing only, and asking with an app's origin,
the pause after each ask and the maximum, and a run that goes on after
failed requests and lists them before the summary. `prefill-summary.test.mjs` checks
the final unasked count offline, including failed asks with and without a cutoff.
