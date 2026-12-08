# `ar/revisit-stats-row.ts`

## Purpose

The stats overlay's revisit row, "revisit: switch G, jump J m": the
generation of the latest stored revisit correction (G) and how far its
switch moved the camera horizontally (J, metres, two decimals). A field
tester reads at a glance whether a correction switched in, next to the
frame time its re-placement costs.

## Public API

- `revisitStatsRowText(correction | null, ignored = 0): string`: the row's
  text; `revisit: switch -, jump - m` when no correction is stored, and `-`
  for a jump that is not a finite number. With `ignored > 0` (a replay that
  dropped the recorded corrections) it reads `revisit: N recorded switches
ignored` (`switch` for one).
- `wireRevisitStatsRow(store, overlay): () => void`: sets the overlay's
  line (`PerfStatsOverlayHandle.setLine`) now and on each change of the
  stored correction or of the replay's ignored count
  (`selectLoopClosuresIgnored`); the returned stop unsubscribes and removes
  the line.

## Invariants & assumptions

- The figure comes from the store (`selectRevisitCorrection`, the
  library's latest stored correction for the live source), not from the
  worker's messages, so it shows what the app placed by.
- It writes only when the stored correction changes: the store fires on
  every pose.
- It never throws, neither from the wiring nor from a store notification
  (a throw there would stop the other subscribers): a failed read of the
  stored correction removes the line and warns once.
- Wired by `wire-ar-scene.ts` only with the stats overlay and the revisit
  correction both on, and by `replay/replay-mode.ts` with the stats overlay
  on (a replay follows the recorded corrections whatever the setting).

## Examples

```ts
const stop = wireRevisitStatsRow(store, statsOverlay);
// on AR session teardown:
stop();
```

## Tests

- `revisit-stats-row.test.ts`: the row follows each stored correction,
  ignores unrelated dispatches and clears on stop; the text with and
  without a correction and with a missing jump; the ignored count; a store whose read throws
  neither breaks the wiring nor a notification.
- `main.visualization-toggles-wiring.test.ts`: wired only with the revisit
  correction on, stopped on re-enter.
- `replay/replay-revisit-correction.test.ts`: the replay row says the
  ignored corrections and is cleared on dispose.

## Related docs

- `wire-ar-scene.ts.md`
- `GpsPlusSlamJs_AppFramework/src/visualization/perf-stats-overlay.ts.md`
