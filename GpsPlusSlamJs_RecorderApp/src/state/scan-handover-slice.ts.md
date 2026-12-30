# `state/scan-handover-slice.ts`

## Purpose

How far a finished scan for a splat is on its way to the page that makes the splat, and whether a splat can be made of it at all. The end page draws its main action from it.

## Public API

- State: `status` (`none`, `saving`, `ready`), `scanId`, `hasPhotos`, `hasDepth`.
- `handoverBegun(scanId)`: the zip was written to the chosen file; its copy is on the way.
- `handoverEnded(scanId)`: the way on is open.
- `handoverRefused(scanId)`: the zip is not proven whole, back to `none`.
- `scanLacks(slice) -> 'photos' | 'depth' | null`: what the recording has none of although a splat needs it.
- `selectScanHandover(state)`: a store without the slice reads as `none`.

## Invariants

- `ready` and the way back to `none` are reached from `saving` only, and only by the scan that is waited for: a late answer of the last scan changes nothing.
- `hasPhotos` and `hasDepth` follow the recorded photo and depth actions, not the counters of the capture: those are gone at a second Stop after a failed one. A photo whose file could not be written counts too.
- Not persisted into recordings, and reset with the next recording.

## Example

```ts
store.dispatch(handoverBegun(id));
store.dispatch(handoverEnded(id));
```

## Tests

- `scan-handover-slice.test.ts`: every transition, late answers, what a scan lacks, a store without the slice.
