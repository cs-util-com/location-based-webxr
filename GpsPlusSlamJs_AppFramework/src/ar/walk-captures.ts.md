# walk-captures.ts

## Purpose

Which photos of a recording a walk is planned with, and in which order. The
pieces of a walk (`walk-windows.ts`) and its held-out photos follow from this
list alone, so every app takes it from here.

## Public API

- `selectWalkCaptures(actions, folder, present) -> WalkCaptures`
  - `actions`: the recorded actions in recorded order; only `CAPTURE_ACTION`
    is read. Their payloads are untrusted.
  - `folder`: where the recording lies in the zip, `""` or with its trailing
    slash. A photo of the same name in another folder is never taken.
  - `present`: the names of the zip's file entries.
  - `{ kind: 'selected', captures, frame, skipped, otherSize }`: one
    `WalkCapture` per kept photo in walk order, the size all of them have, and
    how many were skipped or left out.
  - `{ kind: 'refused', reason }`: a sentence a person can read. **Never
    throws for bad actions.**
- `WalkCapture`: `entry` (the photo's zip entry), `position` and `rotation`
  (raw WebXR, metres, `[x, y, z, w]`, exactly as recorded), `screenRotation`
  (degrees, 0 when absent) and `capturedAt` (epoch ms or null).
- `CAPTURE_ACTION`: `"gpsData/add2dImage"`, the recorder's photo action.
- `DOMINANT_SIZE_SHARE`: 0.8, the share of the photos one size needs.
- `RecordedAction`: `{ type, payload? }`.

## Refusals

- An action that is no object.
- No capture at all, or none whose photo the zip carries.
- A capture whose photo the zip carries with a pose that is not finite
  numbers. One whose photo is missing is skipped before its pose is looked at.
- No size that at least `DOMINANT_SIZE_SHARE` of the photos recorded.

## Invariants & assumptions

- **Skipped captures** (naming no file, or one the zip lacks) are counted. A
  file captured twice keeps its last pose, time and size, once, at the last
  capture's place, as the zip keeps its last write.
- **Photos of another size** or without one are left out and counted: one lens
  fits one size. The share is a starting value, not measured: about one in 160
  of the recordings looked at mixes sizes. 0.6 would also read a walk that
  loses up to four photos in ten; 0.95 would refuse 100 photos for six odd ones.
- **Order.** By `capturedAt` (stable) when every kept capture carries one: the
  photos are encoded side by side, so the written order can differ. One
  untimed capture keeps the recorded order for all.
- The lens is not judged here: whether a recording has one lens, and which, is
  read from its depth samples by the app.

## Examples

```ts
const read = selectWalkCaptures(actions, '', new Set(entryNames));
if (read.kind === 'refused') show(read.reason);
else planWindows(read.captures, WALK_WINDOW_DEFAULTS);
```

## Tests

- `walk-captures.test.ts`: order, skipped and repeated photos, the folder, the
  share one size needs, every refusal.
- The Tour Viewer's `recording-reader.test.ts` and its property test run it on
  whole recordings.
