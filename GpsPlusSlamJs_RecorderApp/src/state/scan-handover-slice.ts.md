# `state/scan-handover-slice.ts`

## Purpose

How far a finished recording is on its way to the page that makes a splat of it, and whether a splat can be made of it at all. The page after the recording draws "Create splat" from it.

## Public API

- State: `status` (`none`, `offered`, `saving`, `ready`), `scanId`, `photos` (how many), `hasDepth`.
- `handoverOffered(scanId)`: the zip was written to the chosen file; its copy is made once the person asks for the splat.
- `handoverBegun(scanId)`: its copy is on the way.
- `handoverEnded(scanId)`: the way on is open.
- `handoverRefused(scanId)`: the zip is not proven whole, back to `none`.
- `scanLacks(slice) -> 'photos' | 'more-photos' | 'depth' | null`: what the recording has too little of for a splat.
- `MIN_SPLAT_PHOTOS` (3): the fewest photos a splat is offered for. Provisional: from one or two views there is no shape to find, but no walk this short was ever trained to compare.
- `selectScanHandover(state)`: a store without the slice reads as `none`.

## Invariants

- `ready` is reached from `saving` only, the way back to `none` from `offered` or `saving`, and both only by the scan that is waited for: a late answer of the last scan changes nothing.
- `photos` and `hasDepth` follow the recorded photo and depth actions, not the counters of the capture: those are gone at a second Stop after a failed one. A photo whose file could not be written counts too.
- Not persisted into recordings, and reset with the next recording.

## Example

```ts
store.dispatch(handoverOffered(id)); // "Create splat" can be tapped
store.dispatch(handoverBegun(id));
store.dispatch(handoverEnded(id));
```

## Tests

- `scan-handover-slice.test.ts`: every transition, late answers, what a scan lacks, a store without the slice.
