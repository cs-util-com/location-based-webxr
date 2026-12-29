# Details near the camera: what is still open

Steps, lines, jetties, gravestones, pavements and the exact water are built near the camera only. These points are open.

- **After a walk into the next map cell, or a change of colours, the old details stay until all new neighbours are there.**
  - Only a page that draws none yet, or those of the user's cell alone, gets them early. `city-builder.ts` waits for every neighbour before it replaces those of all cells (`overAllCells`, `waits`).
  - Waiting only while no details are drawn yet was measured and is too dear. Every arrival would build them again over all cells held: with 4 to 7 cells about 0.3 s in New York, 0.5 to 0.6 s in Cologne and 0.6 to 1.0 s in Tokyo, on a server CPU. The aim was 0.1 s.
  - What could get there: details per map cell, so that an arrival builds only its own.
- **Rules that can be broken with all tests green:**
  - `mask[post] = BRIDGE_END` in `level-water.ts`. It matters in Luxembourg, where posts move by about 12 m.
  - The slope part (`polygonOffsetFactor`) in `layer-order.ts`.
  - The data saver's part of `complete` in `demo-worker.ts`.
  - `BAND_OVERLAP` of the pavements.
- **A mapped width in feet and inches is not read.**
  - `parseLengthMetres` knows `60'`, not `60'0"`, `69.5 ft` or `100 cm`. In 40 map cells of 22 cities, 21 spellings of this kind occur, most of them in New York; such a way gets its usual width.
- **Walls and hedges believe any mapped `width`** (`barriers.ts`). The widest one found in those cells is 4 m, so nothing looks wrong today.
- **Some limits are still measured in the scene's metres,** whose length depends a little on
  where the page was opened (0.006 % over 1.2 km). A thing that lies on such a limit to the
  millimetre can turn or move with the starting point: 10 m to the path a bench faces
  (`facing.ts`), 40 m to the way that shares a bridge's pillars (`bridge-pillars.ts`).
  Gravestones and the colours of roofs no longer do that.
- **The 8 m a peak must stand out before a bridge's end is lowered should stay.** At 5 m, posts in Auckland and Los Angeles would move too.
