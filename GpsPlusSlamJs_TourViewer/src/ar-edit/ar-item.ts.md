# ar-item.ts

## Purpose

An item of the tour as the AR gestures see it: the pose it is drawn at in the numbers of `ar-gesture.ts`, its size with its bounds, and which controls it has. The other way, from a gesture's edit into the tour, is `ar-gesture-write.ts`.

## Public API

- `arItemOf(input)` -> `ArItem | null`. `input` is a `DrawnItemInput` (`../ar-gesture-host.ts`): the visit with its alignment and zero, the item, its AR placement and `drawnThrough`.
  - `foot`: where it stands (x east, y up, z south, in odometry), `headingDeg`: degrees clockwise from the odometry's north.
  - `sizeM`, `sizeBounds`: the value its dots change (a model's largest side, a picture's width, a ground text's reading distance).
  - `turns`, `sizes`, `lifts`: whether it has the knob, the dots and the height handle.
  - null: the gestures have nothing to hold. A view the world does not show, a picture lined up from its viewpoint (a new pose of either shows nothing), or an item at its geo without an alignment or a zero.
- `overGround(item, groundY)` -> `ArItemPose`: the same over a level ground.

## Invariants and assumptions

- **The pose is the drawn one.** An item placed or moved in this visit is drawn at its odometry placement, turn included, whatever its geo says. Any other is drawn from its geo through `drawnThrough`, the alignment of the code whose frame the previews hang it in; without one plainly, through the visit's own alignment.
- **The settle's choice of the moment is not asked.** It is judged anew on every fix, the frame only on a sighting: a code refused at its sighting and inside the bound since is the settle's choice while the item is still drawn plainly, and a code seen at its second print never gets a frame. Read through that choice the item would stand up to the bound (tens of metres) from where the finger sees it.
- **The placement table alone says what an item can do** (`placement/placement-rows.ts`). No kind is named here.
- **An item without a size** (no dots in its row, or its field not set) gets 1 m as a stand-in, so that the ring can be laid out (`AR_PARTS` keeps it between 90 and 150 px). Its bounds hold that value, so no pinch changes it.
- An alignment turns about up only, so a height in odometry is a height in the world and a turn is the same turn in both.
- While the world group eases into a new alignment, an item drawn from its geo trails the pose given here, by a second at most. An item at a placement does not.

## Example

```ts
const drawn = setup.gestures.drawn(id);
const item = drawn === null ? null : arItemOf(drawn);
if (item !== null)
  selected = { pose: overGround(item, groundY), sizeBounds: item.sizeBounds };
```

## Tests

`ar-item.property.test.ts`: the pose against the drawn one within 1 mm and 0.01 degrees, over every kind and view, with and without a stored code, alignments up to 180 degrees apart, items 0.5 to 50 m away; in a code's frame, in another code's, and plainly while the settle would correct it; the controls of every row; what gives nothing to hold.
