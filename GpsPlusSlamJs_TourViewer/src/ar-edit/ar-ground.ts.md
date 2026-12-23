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
- **Else a floor guessed under the phone**, `eyeOverFloorM` below the eye.
- **The item's own foot** where the ground found so is over it, or more than `maxLiftM` below it.

The guess is there for the finger. A drag moves the item's spot on the ground by the pixels the finger went, and at a distance `D` on a plane `h` below the eye a pixel is worth about `(D² + h²) / h` times 1.3 mm. A photo hangs where the phone was held, so a plane at its foot can lie at the eye's height: at 10 m and 10 cm below the eye that is 1.3 m for each pixel, and over the eye the plane is out of the finger's reach. 1.3 m below the eye it is 10 cm.

What that gives:

- on the floor: the floor;
- on a table: the table's top, so the item cannot be pushed through it. To put it on the floor, move it off the table, then lower it;
- on a wall, or in the air before one (a photo taken in the room): the floor below, with the ring there, so it can be lowered;
- farther than the mesh reaches (6 m), off the screen, hidden behind something, or without a mesh: the guessed floor, or the foot of an item that stands lower. The height that the label and the ring then show is counted from a guess. It is written nowhere: an edit holds the item's own height (`ar-gesture-write.ts`).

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
- `eyeOverFloorM` 1.3, a phone held before the chest: swept from 0.3 to 2.0 for items at the eye's height and for eyes 1.0 to 1.8 m over the floor.
  - Too small, the finger throws the item: at 10 m a pixel is worth 44 cm at 0.3, 17 cm at 0.8, 13 cm at 1.0, 10 cm at 1.3, 8 cm at 1.6. The verdict turns at about 0.9, where it passes 15 cm.
  - Too large, the plane lies under the real floor, by what the guess has over the eye's height. An item on the floor then trails the finger (0.77 px per px for an eye at 1.0 m and the guess of 1.3; 0.63 at 1.6), and it can be lowered into the floor by that much. For a creator who stands (1.4 m and more) this begins at 1.4.
  - So 1.0 to 1.4 all do.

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

`ar-ground.property.test.ts`, against a raycast floor, table, wall, slope and crate that end 6 m away (6000 cases of each were run once): the ground for an item on and over each; what hides it; the fallbacks and their order; what a pixel is worth at every height of the item; never over the item; the number of questions; the sweep.
