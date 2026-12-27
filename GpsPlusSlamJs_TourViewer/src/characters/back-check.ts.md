# back-check.ts

**Purpose:** a cheap look at whether the drawing from behind holds its item in the wrong hand. From behind an outline is the other way round; an image AI that forgets it leaves the item on the side where it is seen from the front.

## Public API

- `isBackTheWrongWay(front, back): boolean`: the outline of `back` fits that of `front` clearly better than its mirror image. Two aligned frames of one size. Never throws.

## Invariants & assumptions

- Only a hint in words: the author decides.
- Compared are solid pixels at an eighth of the frames' size: what both outlines cover as a share of what either does, where they fit best within 4 of those pixels sideways.
- A figure whose outline covers more than 0.92 of its own mirror image is not judged: it has no side.
- 0.05 is how much better the wrong way has to fit. A back drawn carelessly fits both ways badly, and says nothing.

Measured on drawn figures with a staff (a person, a large head, a robe): the right back covers 0.93 to 0.95 of the mirrored outline and 0.72 to 0.83 of the other; in the wrong hand it is 0.71 to 0.82 and 0.99. So any value from -0.1 to 0.16 in place of 0.05 gives the same answers. Their own mirror image they cover to 0.71 to 0.83, empty hands to 0.995: the 0.92 can be anything from 0.83 to 0.99. No drawing of an image AI was measured.

## Example

```ts
if (isBackTheWrongWay(frames[0], bottom.frames[0])) say("Look at the hands.");
```

## Tests

`sheet-two-rows.test.ts`: a staff in the right and in the wrong hand, empty hands. `back-check.test.ts`: a careless back, small items.
