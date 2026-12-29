# Details near the camera: what is still open

Steps, lines, jetties, gravestones, pavements and the exact water are built near the camera only. Three points are open.

- **After a walk into the next map cell, or a change of colours, the old details stay until all new neighbours are there.**
  - `city-builder.ts` waits for every neighbour (`overAllCells`, `waits`), so that the details are built once and do not hold the city back.
  - Proposal, not tried: wait only while no details are drawn yet.
- **Rules that can be broken with all tests green:**
  - `mask[post] = BRIDGE_END` in `level-water.ts`. It matters in Luxembourg, where posts move by about 12 m.
  - The slope part (`polygonOffsetFactor`) in `layer-order.ts`.
  - `complete` in `demo-worker.ts`.
  - `BAND_OVERLAP` of the pavements.
- **The 8 m a peak must stand out before a bridge's end is lowered should stay.** At 5 m, posts in Auckland and Los Angeles would move too.
