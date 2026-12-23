# ar-ground.ts

## Purpose

The height of the ground an AR gesture works on: what an item's height is counted from, the plane a finger drags it over, and where its ring lies.

## Public API

- `groundBelow({ view, foot, surfaceAt, last, maxLiftM })` -> the height (m), never null.
  - `foot`: where the item stands (`ArItem.foot`).
  - `surfaceAt(ndc)`: the scanned mesh under a screen point (`CreatorSetup.gestures.surfaceAt`), or null without a mesh. A hit is a point with `up`, how far its surface faces upwards.
  - `last`: the ground this item had before, null for one just selected.
  - `maxLiftM`: `GestureParams.maxLiftM`.
- `AR_GROUND`: the search's numbers.

## The rule

- **One level plane, asked between two gestures and kept from the finger's landing to its end.** Ask when the item is selected and again when a gesture has ended, and draw the ring on the same height that the finger is then judged by.
- **The mesh's height under the item**, where the mesh is seen to pass through the vertical under it.
- **Else the ground the item had before**, if that is below it. Without this an item lifted ten metres away would stand on a ground of its new height, and could not be let down again.
- **Else the item's own foot.**
- Never over the foot, nor more than `maxLiftM` below it.

What that gives:

- on the floor: the floor;
- on a table: the table's top, so the item cannot be pushed through it. To put it on the floor, move it off the table, then lower it;
- on a wall, or in the air before one (a photo taken in the room): the floor below, with the ring there, so it can be lowered;
- farther than the mesh reaches (6 m), off the screen, or hidden behind something: the item's foot. An item that floats there cannot be lowered below where it stands; from nearby it can.

## Why a level plane, and what speaks against it

The mesh under the finger was the other way: the item would then lie on whatever the finger points at. An item dragged past a table's edge would drop by the table's height at once, one dragged to where the mesh ends would jump between the mesh and a plane, and each new scan would move it under a resting finger. A gesture keeps one plane so that none of this happens.

Against it: **on a slope or over a step an item keeps its height instead of following the ground**, so 5 m along a slope of 5 degrees leaves it 44 cm in the air or in the ground, to be put right with the height handle. What would reverse it: creators who place things on slopes. The mesh's height under the item could then be asked once more when the finger lifts.

## How it searches

- From above, the mesh is seen behind every point over the ground and in front of every point under it. The search goes down the item's vertical until that changes, then closes in.
- A level surface that is seen gives the next height to try; most grounds take two or three questions. Where only a wall or nothing is seen it steps down.
- On a slope that falls away from the phone these heights swing from side to side of the ground. Once the ground is known to be between two heights, every second question therefore halves the distance.
- A surface that is too steep to stand on (`leastUp`) is a wall and is passed by.
- What stands before the item is no ground: the mesh then changes from behind to in front without passing through the vertical, and the search ends with none.

## Why these numbers

Swept over 192 places (eye at 1.2 and 1.8 m, items 1.8 to 4.5 m away and up to 1.5 m in the air, with and without a wall behind) on a mesh with up to 5 cm of noise:

- `nearM` 0.15: every value from 0.03 to 0.4 finds the ground; from 0.25 on, noise can cost all 16 questions.
- `firstStepM` 0.3: every value from 0.1 to 0.8 does; a small one asks more often (up to 14 times).
- `leastUp` 0.5 (60 degrees): 0.2 to 0.7 do. At 0.9, 15 grounds are lost to the noise's own slopes.
- `mostPicks` 16: the most any of these needed with the chosen values was 12. Each question is a raycast over the whole mesh, 0.2 to 2 ms on a desktop; not measured on a phone.

## Example

```ts
const groundY = groundBelow({
  view,
  foot: item.foot,
  surfaceAt: setup.gestures.surfaceAt,
  last,
  maxLiftM: DEFAULT_GESTURE_PARAMS.maxLiftM,
});
const pose = overGround(item, groundY);
```

## Tests

`ar-ground.property.test.ts`, against a raycast floor, table, wall, slope and crate that end 6 m away (6000 cases of each were run once): the ground for an item on and over each; what hides it; the fallbacks and their order; never over the item; the number of questions; the sweep.
