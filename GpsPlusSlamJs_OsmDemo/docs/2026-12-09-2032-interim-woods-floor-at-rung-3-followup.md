# Follow-up: the old woods thin to 6.25 % at the last forest rung until the forests are drawn

## Context

The woods governor now steps the forest ladder (`osm-h3/three` `FOREST_RUNGS`, four rungs) instead of three woods shares. OsmDemo does not draw the forests yet, so it maps each rung to a share of its old invented woods: `woodsShare` in `src/woods-readout.ts`, the rung setting's `farDensity x share`.

- Rung 0: 1 (full woods).
- Rung 1: 0.5.
- Rung 2: 0.25.
- Rung 3: 0.0625.

## What changed for a slow phone

- Before, the last woods share was 0.25, so a slow phone always kept at least a quarter of the old woods.
- Now the last rung keeps 6.25 % of them. A phone that walks the whole ladder (still over 50 ms a frame at rung 2) shows a nearly bare map of invented trees.
- This is deliberate for now: the share follows the stand-in density each rung keeps (`farDensity x share`), so the old woods thin roughly as the stand-ins will and the perf log names the same rungs. It is an approximation, not a prediction: it leaves out the near trees that join the stand-ins as `nearM` shrinks (0.5 against 0.508 of the stand-ins at rung 1) and the different cost of a forest tree, so near the 15 % worthwhile line the old woods can step where the forests would rest. Which rung a phone reaches on the forests is measured once they are drawn.

## When it ends

- When the forests are drawn, the rung goes to the forest renderer's `setRung` and the old woods share no longer applies.
- If a phone check before then shows rung 3 reached often and the bare map hurts more than the frame time it buys, a floor on `woodsShare` (for example the old 0.25) is the one-line change, in `woodsShare` only; the governor and the ladder stay as they are.
