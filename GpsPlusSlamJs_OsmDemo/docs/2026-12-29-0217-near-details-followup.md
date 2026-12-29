# Details near the camera: what is still open

Steps, lines, jetties, gravestones, pavements and the exact water are built near the camera only. These points are open.

- **After a walk into the next map cell, or a change of colours, the old details stay until all new neighbours are there.**
  - `city-builder.ts` waits for every neighbour (`overAllCells`, `waits`), so that the details are built once and do not hold the city back.
  - Proposal, not tried: wait only while no details are drawn yet.
- **Rules that can be broken with all tests green:**
  - `mask[post] = BRIDGE_END` in `level-water.ts`. It matters in Luxembourg, where posts move by about 12 m.
  - The slope part (`polygonOffsetFactor`) in `layer-order.ts`.
  - The data saver's part of `complete` in `demo-worker.ts`.
  - `BAND_OVERLAP` of the pavements.
- **The page's layer switches do not reach the details and the jets.**
  - With `poi` off, a fountain mapped as a point loses its model and keeps its jet. With `roads` off, steps and lane lines stay.
  - To follow them, the worker has to name the layer of each jet and each block. The test: `poi` off, and a point fountain draws no jet.
- **A mistyped `width` is believed by most of the city.**
  - `roadWidthM` in `roads.ts` returns any positive number, so a footpath of 3000 m is drawn that wide, and `graves.ts` keeps its stones as far away.
  - Only the pavements, the ground's paint and the trees beside a road have a limit of their own (`WIDEST_PATH_M`, `WIDEST_TRACK_M`, `maxReachM` in `tree-grid.ts`).
  - Proposal, not tried: one limit per kind of way inside `roadWidthM`, and the limits of the pavements and the paint go.
- **A bridge pillar asks for a free place at its middle and its sides, not at its front and back.**
  - `isFree` in `bridge-pillars.ts`; a pillar is 1.2 m thick. 15 of about 2,600 counted pillars stand 2 to 40 % in a house.
  - Proposal, not tried: ask at the four corners.
- **The 8 m a peak must stand out before a bridge's end is lowered should stay.** At 5 m, posts in Auckland and Los Angeles would move too.
