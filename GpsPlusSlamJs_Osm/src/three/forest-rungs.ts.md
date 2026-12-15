# `three/forest-rungs.ts`

## Purpose

The forests' rung ladder: what the woods governor's rung index (`woods-governor.ts`) means for the forest renderer's `setRung`. The governor moves an index and knows nothing of trees; this module owns the settings.

## Public API

- `FOREST_RUNGS`: the ladder, frozen, rung 0 first:
  - rung 0: `{ nearM: 400, farDensity: 1, share: 1 }` (full forests; `nearM` is `FOREST_NEAR_M`);
  - rung 1: `{ nearM: 250, farDensity: 0.5, share: 1 }`;
  - rung 2: `{ nearM: 250, farDensity: 0.5, share: 0.5 }`;
  - rung 3: `{ nearM: 250, farDensity: 0.25, share: 0.25 }`.
- `forestRung(rung)`: the setting of `rung`; a `RangeError` for a value that is not an integer from 0 to 3.

## Invariants & assumptions

- **Its length is the governor's default** (`WOODS_GOVERNOR.rungs`, 4); a test pins the two equal, so the governor stays free of three.js.
- **Trees drawn per ring**, relative to rung 0 (stand-ins out to the tile radius `FOREST_FAR_M`, 2500 m, with the eye at the target):
  - stand-ins: `farDensity x share` of the stand-in trees, plus the trees between `nearM` and 400 m that leave the near ring: 1, 1.016 x 0.5, 1.016 x 0.25, 1.016 x 0.0625, so 1, 0.508, 0.254, 0.063;
  - near crowns: the near ring's area x `share`: 1, 0.39, 0.195, 0.098.
- **Every step cuts at least 45 % of the trees drawn in each ring**, for a wood spread evenly around the eye (a ring's trees in proportion to its area, the model of these counts and of the sweeps; a wood that lies wholly within 200 m of the eye, inside the dithered hand-off of 0.8-1.2 x `nearM` at both rungs, is left unchanged by the first step): the stand-in ring's first step cuts 49.2 % (not 50 %, for the trees that join it from 250-400 m), its next two 50 % and 75 %; the near ring's first step cuts 61 %, its next two 50 %. A phone bound by either ring therefore sees each step buy time, and the worthwhile test (a step must save 15 % of the frame) does not rest it at full forests unless the forest is a small part of the frame.
- **Why not a near-ring-only first step** (a 5-rung ladder with `{ 250, 1, 1 }` as rung 1): on a stand-in-bound timeline it adds 1.6 % to the stand-ins, so it saves nothing, the governor rests at full forests and never tries the rungs below. Swept in `woods-governor.ts.md` ("The ladder at 4 rungs"): it rests all 210 stand-in-bound cases.
- **Never no forest**: every rung draws trees in both rings.
- **What is not known**: whether a step saves a comparable share of the forest's _cost_, not only of its trees. A crown at 300 m drawn as a stand-in quad with `discard` is not necessarily cheaper on a fill-bound phone. The counts above and the sweeps rest on trees drawn; the phone's perf log decides.
- **The 30 % edge**: on a stand-in-bound phone with the forest at 30 % of the frame, the first step saves 0.3 x 49.2 % = 14.8 % of the frame, under the worthwhile 15 %, so such a phone rests at full forests. The boundary is a forest share of 30.49 %: the rule rests while the share x the first stand-in cut is under 0.15, and that cut is 1 - 3,093,750 / 6,090,000 = 0.492 (trees per ring area out to 2500 m, the hand-off at `nearM`), with steady frames seeding the averages exactly; with the hand-off dithered uniformly over 0.8-1.2 x `nearM` it is 30.50 %. It holds for a phone still over the line at rung 1, since the rule judges only a second slow verdict (a phone under it at rung 1 stays there). The 3-rung woods ladder rested at 20-29 %.

## Examples

```ts
import { createWoodsGovernor, forestRung } from "osm-h3/three";

const governor = createWoodsGovernor({ auto: true });
governor.frame(timestamp, chained);
forest.setRung(forestRung(governor.state().rung));
```

## Tests

- `forest-rungs.test.ts`: the exact ladder, frozen; its length equals `WOODS_GOVERNOR.rungs`; trees drawn fall at every step in both rings and never reach zero; every step cuts at least 45 % of each ring (the stand-in ring's first step 49.2 %, the near ring's 61 %); `forestRung` returns each setting and throws for -1, 4, 1.5, NaN and Infinity; frames of 120, 100, 80 and 60 ms on rungs 0-3 walk down one rung per verdict to rung 3, thinned; stand-in-bound, near-bound and mixed timelines (full 55-120 ms, forest 31-80 % of the frame) never rest and end at the first rung under 50 ms, or at the last, with some past rung 1; a stand-in-bound device over the line at rung 1 rests just under the 30.49 % edge and steps just over it; a forest at 10 % of the frame rests at full.
