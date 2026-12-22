# king-figure.ts

## Purpose

The figure that stands for a speaker: a king cut out of card, whose head turns, nods and tilts as the phone did, on a body that only turns.

## Public API

- `createKing(pictures) -> { object, head, pose(phone), dispose() }`
  - `pose(phone)` - the phone's pose; call it every frame.
  - `head` - its origin is the mouth, its +z the way he faces. Add here what belongs to the mouth.
  - `dispose()` - frees shapes, materials and pictures; the king is then unusable.

## Invariants & assumptions

- The mouth is exactly at the phone's place, since that is where the voice sounds from. The real mouth was about a forearm behind it.
- The feet are 1.5 m below the mouth: a short person's king floats a little, a tall person's stands a little in the ground.
- Head and body are each two slotted cards, one with front and back, one with the profile: a single card is a line when seen from its edge.
- Cards that cross have no drawing order, so they are cut out (`alphaTest`), not faded.
- The head lies in the plane of the body and is drawn before it by a depth offset.
- The app framework's standing figure is not used: it turns its front to the viewer, which would hide where the voice goes, and has no profile.

## Example

```ts
const king = createKing(paintKing());
scene.add(king.object);
king.pose(poseAt(seconds));
```

## Tests

- `king-figure.test.ts` - the place, the way he faces, nod and tilt, cards for every side.
