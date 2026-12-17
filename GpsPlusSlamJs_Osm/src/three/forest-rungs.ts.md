# `three/forest-rungs.ts`

## Purpose

The forests' rung ladder: what the woods governor's rung index (`woods-governor.ts`) means for the forest renderer's `setRung`. The governor moves an index and knows nothing of trees; this module owns the settings.

## Public API

- `FOREST_RUNGS`: the ladder, frozen, rung 0 first:
  - rung 0: `{ nearM: 1440, farDensity: 1, share: 1 }` (full forests; `nearM` is `FOREST_NEAR_M`, the close ring the one the page asked for);
  - rung 1: `{ nearM: 400, detailM: 300, farDensity: 1, share: 1 }` (every tree still, in small rings);
  - rung 2: `{ nearM: 250, farDensity: 0.5, share: 1 }`;
  - rung 3: `{ nearM: 250, farDensity: 0.5, share: 0.5 }`;
  - rung 4: `{ nearM: 250, farDensity: 0.25, share: 0.25 }`.
- `forestRung(rung)`: the setting of `rung`; a `RangeError` for a value that is not an integer from 0 to 4.

## Invariants & assumptions

- **Its length is the governor's default** (`WOODS_GOVERNOR.rungs`, 5); a test pins the two equal, so the governor stays free of three.js.
- **What a step has to buy.** A step helps a phone only in the share it cuts of the cost that binds it, so each cost has its own question:
  - bound by **vertices** (the near crowns): the step must shrink the near or the close ring, or draw a smaller share of it;
  - bound by **draws** (two a near tile, two more where it is split between close and mid crowns): the step must bring fewer tiles into those rings;
  - bound by **the sorting** of close from mid crowns while the eye moves: the step must shorten the edge of the close ring or draw fewer trees on it;
  - bound by **pixels or the stand-ins**: the step must draw fewer stand-ins. A smaller near ring does the opposite, its trees join them.
- **The rule of the ladder.**
  - The first step takes the wide ring away, and at least 45 % of the near trees, the vertices, the draws and the sorting with it. It cannot cut the stand-ins (it adds 18.8 %), so the governor does not judge it (`WOODS_GOVERNOR.judgeRung` is 2, the first rung with fewer stand-ins than the rung before; a test ties the two).
  - Every step from there on cuts at least 45 % of the trees drawn in **each** ring: the near ring 60.9, 50 and 50 %, the stand-ins 49.6 (not 50, for the trees that join from 250-400 m), 50 and 75 %. A phone bound by either ring sees each of them buy time, and the worthwhile test (a step must save 15 % of the frame) does not rest it at full forests unless the forest is a small part of the frame.
  - Against rung 0, the first judged rung still draws 40 % fewer stand-ins.
- **The model behind these numbers** is a wood spread evenly around the eye, a ring's trees in proportion to its area, the stand-ins out to the tile radius `FOREST_FAR_M`. What each step cuts there, in per cent:
  - stand-ins: -19, 50, 50, 75;
  - near trees: 92, 61, 50, 50;
  - vertices: 87, 29, 17, 10 (every held tree's stand-in keeps its four corners at every rung, so the lower steps buy less here);
  - draws: 85, 27, 0, 0 (below rung 2 only the stand-ins' batches and the nearest tiles are left);
  - sorting: 85, 20, 50, 50.
- **Rung 1 is a whole picture of its own**: every tree, in the rings the forests had before the wide ones. A phone that cannot hold the wide ring loses that ring and nothing else.
- **The ladders that were compared**, on 48 simulated devices for each cost and for two mixtures (55-120 ms a frame, the forest 31-80 % of it; counted with trees planted out to 2500 m, the radius at the time), counting those that rest at full forests though the forest is what makes them slow:
  - the ladder from 400 m on with its first ring widened to 1440 m: 22 stand-in-bound devices rest, its first step cuts only 26 % of the stand-ins. Thinning the stand-ins to 34 % there repairs it, and draws a sparser forest on every slow phone than before;
  - this ladder with its first step judged: all 48 stand-in-bound devices rest, 29 and 30 of the two mixtures;
  - this ladder, judged from rung 2: none, and each device ends at the first rung under the line or at the last;
  - a middle rung of 720 and 600 m between rungs 0 and 1: none either, if it is not judged. It is left out because it costs every slow phone one more verdict and buys little: in a solid wood seen from 1500 or 2800 m the step from it to rung 1 cuts 35 and 0 % of the near vertices;
  - 1440, 720, then 250 m: none, but a phone loses the picture of rung 1.
- **What this costs.**
  - A phone bound by the stand-ins alone passes rung 1 at a longer frame than at rung 0 (the forest's part up to 1.19 times) for the two seconds of one verdict.
  - A phone whose slowness is not the forest takes two steps in place of one before it gets its trees back.
  - A phone under 36 ms at rung 1 and over 50 ms at rung 0 tries rung 0 again after 5, 10 and 20 minutes and then every 30 (`WOODS_GOVERNOR.restS`, `restMaxS`), each time for the 2 s of a verdict.
  - With noisy frames 4 of 576 simulated devices end at frames 14 to 16 % longer than on the ladder from 400 m down; the others end no slower.
- **The 30 % edge**: a stand-in-bound phone rests at full forests when the forest's share of the frame at rung 1 x the first judged cut is under 0.15. That cut is 1 - 6,093,750 / 12,090,000 = 0.496 (trees per ring area out to 3500 m, the hand-off at `nearM`), so the edge is a share of 30.24 % at rung 1, which is 26.7 % of the shorter frame at rung 0, with steady frames seeding the averages exactly. It holds for a phone still over the line at rung 2 (a phone under it at rung 1 or 2 stays there).
- **Never no forest**: every rung draws trees in both rings.
- **What is not known**: how a phone's frame divides between these costs, and whether a stand-in quad with `discard` is cheaper than a crown on a fill-bound phone. The sweeps rest on counts; the phone's perf log decides.

## Examples

```ts
import { createWoodsGovernor, forestRung } from "osm-h3/three";

const governor = createWoodsGovernor({ auto: true });
governor.frame(timestamp, chained);
forest.setRung(forestRung(governor.state().rung));
```

## Tests

- `forest-rungs.test.ts`:
  - the exact ladder, frozen; its length equals `WOODS_GOVERNOR.rungs`; it is monotone and never reaches no forest;
  - the governor's first judged rung is the first that draws fewer stand-ins than the rung before;
  - every judged step cuts at least 45 % of each ring, and the first step at least 45 % of the near trees, the vertices, the draws and the sorting;
  - `forestRung` returns each setting and throws for -1, 5, 1.5, NaN and Infinity;
  - frames of 140, 120, 100, 80 and 60 ms on rungs 0-4 walk down one rung per verdict to rung 4, thinned;
  - devices bound by the stand-ins, the near trees, the vertices, the draws, the sorting or a mixture, run for an hour, never rest, and end at the first rung under 50 ms, or at the last, with some past rung 1;
  - steady devices of every kind, the forest 10-80 % of the frame, change at most 12 times in the first hour and 6 in the third;
  - slow frames that were not the forests' doing lock no device: one the first step helps is back at it, one that meets a dense forest later is thinned, and a fast one has its full forests back, each within the rest it had earned;
  - a slow load of 2.5 to 120 s leaves no trace once the governor has started over: each device of 20-60 ms is where it would be without the load;
  - a stand-in-bound device rests just under the 30.24 % edge and steps just over it;
  - a forest at 10 % of the frame rests at full, unless a rung up to the judged one brings the frame under the line.
