# `state/scan-handover-slice.ts`

## Purpose

How far a finished scan for a splat is on its way to the page that makes the splat. The end page draws its main action from it.

## Public API

- State: `status` (`none`, `saving`, `ready`), `scanId`, `copied`.
- `handoverBegun(scanId)`: the zip was written to the chosen file; its copy is on the way.
- `handoverEnded({ scanId, copied })`: the way on is open. `copied: false` means that the scan is safe in its file only.
- `handoverRefused(scanId)`: the zip is not proven whole, back to `none`.
- `selectScanHandover(state)`: a store without the slice reads as `none`.

## Invariants

- `ready` and the way back to `none` are reached from `saving` only, and only by the scan that is waited for: a late answer of the last scan changes nothing.
- Not persisted into recordings, and reset with the next recording.

## Example

```ts
store.dispatch(handoverBegun(id));
store.dispatch(handoverEnded({ scanId: id, copied: true }));
```

## Tests

- `scan-handover-slice.test.ts`: every transition, late answers, a store without the slice.
