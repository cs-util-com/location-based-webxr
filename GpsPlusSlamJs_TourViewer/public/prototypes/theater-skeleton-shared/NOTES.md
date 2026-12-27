# Theater: a figure that moves by a rough skeleton (shared core)

One front picture becomes a figure that nods, turns, tilts and walks. A rough
skeleton of eight marked points says where its joints are. The first one is
guessed from the outline; the pages beside this folder let a person correct it.

`index.html` shows six figures at once with nothing marked by hand.

## What a page needs

```js
import { builtIn, drawn, fromFile, fromSaved, listSaved, pixelsOf, smaller } from "../theater-skeleton-shared/figures.js";
import { guessSkeleton } from "../theater-skeleton-shared/guess.js";
import { createStage } from "../theater-skeleton-shared/stage.js";
import { groundOf } from "../theater-skeleton-shared/ground.js";
import { keepSkeleton, keptSkeleton, LIMBS, MARKED, DERIVED, pointsOf, readSkeleton, withLimb, withPoint } from "../theater-skeleton-shared/skeleton.js";
```

The page's import map must name `three`.

- **A look** is a figure's pictures and size: `{ key, name, pictures, layout, neckSeen, sizeM, headM }`.
  - `builtIn("king")`, `drawn("robot")`, `await fromFile(file)`, `await fromSaved((await listSaved())[0])`.
  - `fromFile` takes one figure, or a sheet of four beside each other.
  - `pictures.back` may hold a picture from behind. Without one the back is painted from the front.
  - `smaller(look, 300)` is the same figure for a quick preview.
- **A skeleton** is plain JSON: `{ version: 1, points, limbs, sure }`.
  - `points[name]` is `[x, y]` in parts of the picture's height, x from its middle, y from its top.
  - R and L are the figure's own sides: its right hand is on the left of the picture.
  - `limbs[name]` is `{ swings, front }` for `armR`, `armL`, `legR` and `legL`.
  - `sure[name]` goes from 0 (made up) to 1 (a person put it there).
- **Functions**
  - `guessSkeleton(pixelsOf(look.pictures.idle), look.layout, look.neckSeen)` makes the first one.
  - `pointsOf(skeleton, groundOf(pixels))` adds the points that follow from the marked ones.
  - `withPoint(skeleton, name, [x, y])` and `withLimb(skeleton, name, { swings })` give a changed copy.
  - `keptSkeleton(look.key)` and `keepSkeleton(look.key, skeleton)` use this device's storage.
- **A stage** acts the demo path on a canvas: `createStage(canvas, (ms) => ...)`.
  - `show([{ look, skeleton, mesh? }])` takes one figure, or up to six.
  - `change(n, skeleton)` swaps the skeleton while the figure goes on moving.
  - `seek(second)` with `DEMO_AT` of `move.js` jumps to one movement.
- **Without the stage:** `createFigure(look, skeleton).update(head, dt, { viewer, loudness })` takes any path of a head.
  - `update(head, dt, { viewer, pose: { armR: 0.4, head: -0.2 } })` holds single parts by hand, in radians. The feet then stay where they are.

`real/theater.js` is bundled from the theater's own code. After a change there,
run `node real/build.mjs <path to esbuild/lib/main.js>`.

## How it works

- **Parts.** Every bone is a thick line. A cell of the picture belongs to the bone it is nearest to inside of the outline, so a hand beside the hip does not pull the hip.
- **Layers, from behind to the front:** arms marked as behind, legs, body, head, arms in front. A leg marked as in front lies over the body. Seen from behind the order turns round, and the head stays on top.
- **Soft seams.** A leg and the head take none of the movement at their seam and all of it a little further on, so no gap opens there.
- **What an arm uncovers.** The colour of the body goes on for 7 % of the height behind it. Around the shoulder the body keeps its own picture.
- **An arm that stays** is part of the body and slides as a whole in a turn. A torch stays straight and beside the head.
- **A robe** has no legs. Its hem follows the two feet with about half of the movement.
- **The ground.** Legs that are apart are shorter, so the figure sinks until its lower foot stands. A foot drawn a little higher than the other comes down to the same ground while it walks. The shadow stays on the floor, so the hop shows.
- **The nod** is softer than the theater's. A head that ends at its own chin is short, and the theater's nod pushed the mouth into the neck.

## Ranges that were tried

A painted warrior with a torch and an axe, and the drawn robot. Each value was
looked at in both ends of a step. All chosen values are provisional: two figures
are no proof for every picture.

- **Leg swing 10, 18, 25, 35 degrees. Chosen: 18.**
  - 10 shuffles. 18 reads as a walk.
  - 25 crosses the feet on top of each other. At 35 the knees fold like rubber and the upper body drops visibly.
- **Arm swing 8, 14, 25 degrees. Chosen: 10.**
  - Up to 14 a free arm looks right.
  - At 25 the filled colour shows as torn flakes at the armpit.
  - An arm with an axe across the legs breaks already at 8: the hand leaves the axe. Such an arm must stay with the body.
- **Blend 0.01, 0.02, 0.04, 0.08, 0.12 of the height. Chosen: 0.04 at head and arms, 0.08 at the legs.**
  - Up to 0.04 a leg shows a step in its rim below the hip.
  - 0.08 is smooth. At 0.12 the whole thigh bows.
  - The head stays at 0.04: a longer way leaves too little of a short head to nod.
- **Triangles 300, 600, 900, 1500, 4000. Chosen: 900.**
  - 300 gives corners in a bent shin. From 600 on no difference was seen.
- **Grid 100, 120 and 240 rows. Chosen: 240, and 100 for a preview while a finger drags.**
  - A figure of 1100 pixels takes about 400 ms to build with 240 rows, a preview of 300 pixels with 100 rows about 50 ms. Measured on a desktop computer.
- **Time per frame:** six figures take about 1.4 ms on a desktop computer. No phone was measured.

## Known limits

- **The guess is wrong** where the outline does not tell: a plume taken for the head, wide sleeves, four-legged animals, ghosts. `sure` is low there.
- **Legs that nearly touch** are parted too low, and the knee then bends below the seam.
- **From behind** the painted back is streaks, as it is today. A sheet with one picture from behind is what helps.
- **A mouth picture** whose chin is lower than that of the first one is cut a little at the neck.
- **Walking towards the viewer** only lifts the feet; nothing gets shorter in depth.
