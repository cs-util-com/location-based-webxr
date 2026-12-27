# visit-drawn-pose.ts

## Purpose

Where an item of the tour is drawn in a running AR visit, in the visit's odometry. One rule for the three that must agree: the previews that draw it (`creator-previews.ts`), the gestures that take it (`ar-edit/ar-item.ts`) and the edit that is written from it (`ar-pose-write.ts`). Two rules would make the item jump the moment a finger takes it, and write the jump.

## Public API

- `DrawnItemInput`: the item, its AR placement, the visit with its alignment and zero, and `drawnThrough`, the alignment of the code whose frame the previews hang it in.
- `drawnInVisit(input)` -> `NuePose | null`. Null for an item at its geo without an alignment or a zero.

## Invariants and assumptions

- **An item placed or moved in this visit** is drawn at its placement, turn included, whatever its geo says.
- **Any other is drawn from its geo**: through `drawnThrough` where a code's frame holds it, else plainly, through the visit's own alignment.
- **One that this visit only turned** (`place: "geo"`) is drawn at its geo's place with its placement's turn.
- **The settle's choice of the moment is not asked.** It is judged anew on every fix, a code's frame only on a sighting: a code refused at its sighting and inside the bound since is the settle's choice while the item is still drawn plainly, and a code seen at its second print never gets a frame. Read through that choice the item would stand up to the bound (tens of metres) from where the creator sees it.
- A placement of an earlier visit counts as none: its odometry is gone.
- The previews pass the world group's matrix as `alignment`, which eases into a new alignment for up to a second; the gestures pass the alignment itself. In that second an item at its geo trails the pose given here.

## Example

```ts
const drawn = drawnInVisit({
  object,
  placement,
  visit,
  alignment,
  zero,
  drawnThrough,
});
```

## Tests

- `ar-edit/ar-item.property.test.ts`: the pose of every kind and view against the geo and the placement it comes from, in a code's frame, in another code's, and plainly while the settle would correct it.
- `authoring-settle.test.ts` `expectHeldWhereDrawn`: the same against the scene graph of the composed page.
