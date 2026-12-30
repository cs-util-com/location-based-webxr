# scan-slice.ts

## Purpose

The state of a scan of this phone that waits for its splat, and the rule for starting it.

## Public API

- `scanReducer`, `scanActions`, `ScanState`, `ScanFound`.
- `automatic(live, scan)` - `"start"`, `"wait"` (not everything is known yet) or `"never"`.
- `waitsBeside(live, scan)` - whether another scan waits beside the run that is there.

Example: `if (automatic(live, scan) === "start") store.dispatch(scanActions.startSpent())`.

## Invariants & assumptions

- A scan starts by itself only if the address asks for it, that very copy is here and whole, it
  was never tried, it is certain that no earlier run is there, and there is a graphics card for it.
  "Another tab has a run" and "nobody can tell" are not "none".
- `mayStart` is true only after a visit that asks for a scan, and never comes back once spent.
- `looked` replaces everything known of the scan. `trouble` stays only where it is still the same one.
- `done("no-file")` takes the kept file away: the next way is the file dialog.
- The copy, its lock and the storage live outside (`live-scan.ts`).

## Tests

`scan-slice.test.ts`; in the whole page `live-scan.test.ts`.
