# ar-ground.ts

## Purpose

The height of the ground an AR gesture works on: what an item's height is counted from, the plane a finger drags it over, and where its ring lies.

## Public API

- `groundBelow({ view, foot, edgeM?, surfaceAt, last, maxLiftM })` -> `Ground`: the height `y` (m), and `guessed` where no mesh showed it, now or before. `meshY`: the mesh's own height, also where the item's lower edge is under it and `y` with it; absent where none was seen.
  - `edgeM`: how high over its foot the item's lower edge is; a picture's pose is its middle. Absent: at its foot.
  - `foot`: where the item stands (`ArItem.foot`).
  - `surfaceAt(ndc)`: the scanned mesh under a screen point (`CreatorSetup.gestures.surfaceAt`), or null without a mesh. A hit is a point with `up`, how far its surface faces upwards.
  - `last`: the ground this item had before, null for one just selected.
  - `maxLiftM`: `GestureParams.maxLiftM`, counted from the lower edge.
- `groundAround({ view, spot, surfaceAt, maxLiftM })` -> the height of the mesh at a spot, searched from `spot.y` down, or from up to 1.6 m higher where the mesh is over it; null where it is not seen. For an item that stands in the ground and was moved: it goes along with the ground.
- `heightOn(newY, item, edgeM, ground)` -> the height of an item's pose once it is put on level ground at `newY`. `item`: its `foot` and whether that is the `middle` of it (`ArItem`).
  - One that hangs, its lower edge more than 0.3 m over `ground`, is as far over the new ground as it was over the old one.
  - One that was raised keeps that height: any other than a picture or a video, its pose more than 0.3 m over the mesh (`meshY`). A new model whose pose is its middle stands half in the ground, and its creator raises it until it stands on it; its lower edge is on the ground then, and only its pose shows that it was raised. The price: one raised by 0.3 m or less, so one up to 0.6 m high that was raised by half of itself, goes back onto its pose.
  - One that stands comes to stand as a newly placed item does: a picture and a video on their lower edge, any other on its pose.
  - Where `ground` is only guessed, a picture or a video is held against `newY`, so on a level floor it keeps its height; any other stands. The price: without a mesh, a picture that stood on a table floats at the table's height over the floor.
  - 0.3 m: a scanned mesh lies up to 16 to 30 cm off. At 0.15 an item that stands would be taken for a hanging one and float by the mesh's error; at 0.5 a picture hung low would drop to the floor.
- `searchGround({ view, foot, edgeM?, surfaceAt, last, maxLiftM })` -> the same height, from a generator that asks the mesh at most once per `next`. `view` and `foot` are functions: a phone in a hand moves between the frames the search is spread over. Each question is asked from where the phone is then; the last rule holds the ground against where the item stands at the end.
- `AR_GROUND`: the search's numbers.

## The rule

- **One level plane, asked between two gestures and kept from the finger's landing to its end.** Ask when the item is selected and again when a gesture has ended, and draw the ring on the same height that the finger is then judged by.
- **The mesh's height under the item**, where the mesh is seen to pass through the vertical under it.
- **Else the ground the item had before**, if that is below it. Without this an item lifted ten metres away would stand on a ground of its new height, and could not be let down again.
- **An item that was pushed into the ground is not asked about here at all**: its record says where that ground is (`ar-gesture-layer.ts`). The mesh over its foot would else become its ground, and its depth would be gone at the next touch.
- **Else the item's own lower edge, where it lies `leastUnderEyeM` (0.9 m) or more below the eye; a higher one gets a plane that far below the eye.**
- **The item's own lower edge** where the ground found so is over it, or more than `maxLiftM` below it. A mesh lies up to a few decimetres off, so one over the lower edge is no sign that the item stands in the ground: taken for one, a picture on the floor lost its lower 14 to 34 cm to every visitor by a touch of its height, under a mesh 16 to 30 cm too high. The price: an item that does reach into the floor is cut at its old lower edge when it is pushed on.
- **A guessed ground is none to push an item into**: the visitor would see it cut in the air. So without a mesh nothing can be pushed in. Its own lower edge is not enough: with a phone at 1.3 to 1.7 m, whatever hangs or lies up to 0.3 to 0.8 m high would be cut there.

The lower plane is there for the finger. A drag moves the item's spot on the ground by the pixels the finger went, and at a distance `D` on a plane `h` below the eye a pixel is worth about `(D² + h²) / h` times 1.3 mm. A photo hangs where the phone was held, so a plane at its foot can lie at the eye's height: at 10 m and 10 cm below the eye that is 1.3 m for each pixel, and over the eye the plane is out of the finger's reach. 0.9 m below the eye it is 15 cm.

What that gives:

- on the floor: the floor;
- on a table: the table's top, which catches the item. Pushed on, it stands in the table. To put it on the floor, move it off the table, then lower it;
- on a wall, or in the air before one (a photo taken in the room): the floor below, with the ring there, so it can be lowered;
- farther than the mesh reaches (6 m), off the screen, hidden behind something, or without a mesh: the item's own foot, or the plane 0.9 m below the eye. Nothing says there where the floor is, so the height that the label and the ring show is counted from that plane. It is written nowhere: an edit holds the item's own height (`ar-gesture-write.ts`).
  - An item that hangs higher can be lowered as far as that plane, and not to a floor below it. One that stands lower cannot be lowered. From nearby, over a mesh, both can.

## Why a level plane, and what speaks against it

The mesh under the finger was the other way: the item would then lie on whatever the finger points at. An item dragged past a table's edge would drop by the table's height at once, one dragged to where the mesh ends would jump between the mesh and a plane, and each new scan would move it under a resting finger. A gesture keeps one plane so that none of this happens.

Against it: **on a slope or over a step an item keeps its height instead of following the ground**, so 5 m along a slope of 5 degrees leaves it 44 cm in the air or in the ground, to be put right with the height handle. What would reverse it: creators who place things on slopes. **An item that stands in the ground is the exception**: the mesh is asked once more where the finger lifts, and the item keeps its depth there. Left at its height it would be cut in the air down a slope and vanish up one.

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
- `mostPicks` 16: the most any of these needed with the chosen values was 12. Each question is a raycast over the whole mesh, 0.2 to 2 ms on a desktop; not measured on a phone. On a dense mesh (about 100 000 triangles) all 16 in one frame took 70 ms on a server, so a resting item's look asks one per frame (`searchGround`).
- `leastUnderEyeM` 0.9: measured for eyes 0.4 to 1.8 m over the floor, items 1.5 to 30 m away and from the floor up to the eye.
  - What a pixel is worth at worst, for an item 0.9 m or less below the eye: 0.4 cm at 1.5 m, 1.4 cm at 3 m, 4 cm at 5 m, 15 cm at 10 m, 33 cm at 15 m, 58 cm at 20 m, 1.3 m at 30 m. **So a drag is fine up to about 10 m** and coarse beyond it. For 15 cm at 20 m the plane would have to lie 3.6 m below the eye, far under any floor.
  - The verdict turns at 0.9: at 0.8 a pixel passes 15 cm at 10 m.
  - An item on the floor keeps its foot for every eye from 0.9 m up. A lower eye puts the plane under the floor, by 0.4 m for an eye at 0.5 m: the item then moves about 0.6 px per pixel of the finger and can be lowered that far into the floor.
  - Two other answers for a low eye were measured. A plane 1.3 m below the eye brings a pixel at 10 m down to 10 cm, and sinks twice as far (0.8 m, 0.4 px per pixel). Keeping the foot where it is seen from 5 degrees above or more is exact for a low phone up to 5 m away, but then an item 0.3 to 0.9 m below a standing creator's eye cannot be lowered from nearby and can from farther off.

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

`ar-ground.property.test.ts`, against a raycast floor, table, wall, slope and crate that end 6 m away (6000 cases of each were run once): the ground for an item on and over each; what hides it; the fallbacks and their order; what a pixel is worth at every height of the item; never over the item; the lower edge of an item whose pose is its middle; the ground beside, up a kerb and down a step; the number of questions; the sweep; the height on another ground (`heightOn`) for what hangs, what was raised, what stands and a guessed ground, on both sides of 0.3 m.
