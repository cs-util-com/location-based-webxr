# `measure-height-steps.mjs`

## Purpose

Answers one question on real height tiles: when the user walks on, under how
many of the drawn map cells do the heights change? Each load of other heights
builds every cell again, because the stamp of the heights is one for the whole
grid ([`city-builder.ts`](../src/worker/city-builder.ts.md)). A key per cell pays
only if many cells keep both their heights and the rest of their key. Run by
hand.

## Usage

```bash
pnpm run measure:heights                         # both places, the app's sources
pnpm run measure:heights --outer=aws             # where Mapterhorn is blocked
pnpm run measure:heights --place=flat --steps=100
```

- `--place=flat|valley`: Ferrara on its plain, or Lauterbrunnen between its
  walls. Without it both run side by side, each in its own process.
- `--steps=<m,m>` (25,50,100,200).
- `--outer=mapterhorn|aws|none` (mapterhorn, as in the app): the source of the
  ground beyond the near square; `none` measures the near square alone.
- `--browser=<path>`: a Chromium other than Playwright's own. The tiles are
  decoded in a browser, as in the app: Node reads no WebP.
- Behind a proxy Node needs `NODE_USE_ENV_PROXY=1`.
- All steps at both places take about 1.5 minutes, one step at one place half a
  minute. Nothing is written to disk.

## What a line says

- `build window moved`: the share of steps after which the box of the build is
  another one, over 2000 even starts and headings. It is part of every cell's
  key, so each cell is built again whatever its heights are.
- `cells`: cells drawn before and after a step, over 6 starts and 4 headings,
  once with the seven cells alone and once after a walk of 4 km, with visited
  cells beside them.
- `same grid`: the step stayed at the same point of the 48 m lattice, so the
  load brings the held heights again.
- `margin`: how far beyond the cell's box the heights are compared.
- `>0.01 m`: the share of cells with a larger change of height somewhere in that
  box; `own` for the cell under the user alone; `kept` is the share a key per
  cell would save: no such change, and no moved window.

## Result (2026-12-22)

**Measured with a ground centred on the user.** The ground and the build's box
lie around the user's map cell, so steps inside a cell change neither, and only
a step into another cell builds again.

Near heights and outer part from the AWS tiles (`--outer=aws`), because
Mapterhorn could not be reached from the measuring machine. **With the app's
preferred source there are no numbers yet.** Changes over 1 cm in the cell's own
box, from the seven cells alone to those with visited ones:

- **25 m:** window moved 32 to 33 %; changed 32 to 36 % (plain), 29 to 31 %
  (valley); kept 43 to 45 % and 54 to 56 %. Half of these steps bring the held
  grid again. Of the cells of the other half, 59 to 72 % changed.
- **50 m:** window moved 59 to 61 %; changed 67 to 74 % and 65 to 70 %; kept 9 to
  13 % and 8 to 12 %.
- **100 m, the step of a walk in AR:** window moved 95 to 96 %; changed 83 to
  88 % and 76 to 84 %; kept 1 to 2 % and 1 %.
- **200 m:** window moved in every step; changed 89 to 93 % and 86 to 91 %; kept
  none.

What the verdict (a key per cell does not pay) rests on:

- **The step:** at none of the four do half of the cells built again keep their
  heights.
- **The limit for a change:** 0.5 m instead of 1 cm gives 81 % instead of 83 to
  88 % on the plain at 100 m, and the same as 1 cm in the valley. Compared to the
  last bit every cell changes after a move, by rounding alone, so a key per cell
  would have to round.
- **The margin:** 500 m around the box raises the 100 m shares to 93 to 96 %.
- **The outer part:** without it (`none`) at least 89 % change at 100 m, also at
  0.5 m.
- **The window:** as long as it moves in 95 % of the steps, no share of unchanged
  heights helps. A key per cell would first need a window that stays.

The heights change at two edges that walk along with the user, not in between.
Counted once by hand for the 100 m steps, over all points that changed by more
than 1 cm: 72 to 77 % lie at the end of the measured ground and beyond it, where
the edge's height goes on (visited cells reach there), and 20 to 24 % at the near
square's edge, 2.4 km from the user, where 12 m posts meet 48 m ones (it crosses
the cells around the user). The cell under the user changes in 13 to 21 % of the
steps only.

## Public API

For its test: `spread`, `stepped`, `largestDifferences`, `boxInFrame`, `shareOf`.

## Invariants & assumptions

- **The heights come through the app's own code** (`createDemProvider`,
  `createTerrainField`, `createTerrainLoads`), loaded with Vite, better heights
  that arrive later included. A changed source or grid is measured as it is.
- Heights are compared above their source's zero, as in AR. On the desktop each
  grid measures from the height under the user, and the page moves the parts by
  the difference.
- **It ends with an error, never with a number, when heights are missing:** a
  failed near tile would be filled with an average, and a missing outer part
  would measure another ground.
- A cell's build reads the whole geometry of its features, which can reach past
  the box; the margin stands for that and is a guess.

## Tests

`measure-height-steps.test.mjs`: the comparison on grids that moved, changed
beside the box or end before it; the sample's directions and starts; the box in
metres; a share of nothing. No test loads a tile.
