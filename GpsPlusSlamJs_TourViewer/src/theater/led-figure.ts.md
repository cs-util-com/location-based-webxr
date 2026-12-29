# led-figure.ts

## Purpose

A figure that was led, as it is seen: its way from `led-track.ts`.

## Public API

- `placeLed(led, size, recorded) -> (t, phone) => PlacedFigure` - `led` has at least one frame. `recorded(t)` is where the phone was, `phone` the same as it is corrected.
- `placedLed(frame, headM) -> PlacedFigure` - the figure of one frame, also while it is still led.
- `StoredLed` - `{ track, isShort }`; `isShort`: some of the way is missing.
- `letDown(figure, s) -> PlacedFigure` - `s` seconds after nobody leads it any more. A figure that is not led is given back itself.
- `seenHead(figure) -> Pose` - its head as it is drawn, lower and looking down in a duck. Without a squash the very same head.
- `DUCK_PART`, `DUCK_LEAN` - how far a full duck lowers the head, and how far that looks down.
- None throws.

## Invariants & assumptions

- **It looks the way it was led, with a level head.** The phone's nod and tilt are left out: they point to where the figure goes. A phone that looks steeply down for a duck would turn the head upside down. Only the duck itself lowers the look.
- **A way that is short:** from its last frame on the figure is carried like any other small one, counted from where it stood then and on the surface below that. It goes over within 0.3 s, and one that was in the air comes down meanwhile.
- **What ends in the air falls** with the walk's own gravity, from rest, whatever it was doing. Who was ducked stays ducked; the squash of a landing is gone after 0.2 s. A figure that was still climbing is not lifted.
- 0.3 s, 0.2 s and falling from rest are choices, not yet judged on a phone.

## Example

```ts
const place = placeLed(stored.led, size, (t) => poseAt(track, t));
const placed = place(2.5, poseAt(corrected, 2.5));
```

## Tests

- `led-figure.test.ts` - written, read and played within 1 mm of what was led, at 30, 60 and uneven frames and four room heights; a phone straight down in a duck, who is a metre or more; a way that ends at nine moments; falling, ducked, climbing.
- `actor-path.led.test.ts` - the same in a scene: cropped, gone on from, stretched, put elsewhere.
