# `state/recording-measurements.ts`

## Purpose

Gives a page the measured lines and areas of a recording as plain data. The page needs neither the recorder nor a store.

## Public API

- `measurementsOfRecording(actions, { moveRay? }): RecordedMeasurements`: `actions` are all actions of the recording in recorded order, as `loadActionsFromZip` or `loadActionsFromEntries` give them (the `action` of each entry). They are untrusted. **Never throws.**
- `RecordedMeasurements`: `{ frame, measurements }`. Each measurement has:
  - `id` and `isClosed` (an area: the last point is joined with the first).
  - `points`: at least one, each `{ id, position, errorM, isWeak, capturedAt }`, `position` in metres, `capturedAt` when its last ray was aimed (epoch ms, as of a photo).
  - `segments`: `{ fromId, toId, lengthM, errorM }`, the closing side of an area too. `isUncertain: true` is added when the tracking moved its frame between the two points: the length may then be wrong by far more than `errorM`.
  - `areaM2`: the size an area is named by, from above when it is tilted by up to 10 degrees, else that of its surface. Missing for a line, for an outline that crosses itself and for points on one line.
- `moveRay(ray) => { origin, direction }`: moves each ray before the points are worked out, for a page whose photos got corrected positions. Lengths, errors and sizes are then those of the moved rays. Ray and answer are raw WebXR in the tracking frame of the ray's own moment (`capturedAt`): a relocalization is carried over after it, so an answer that already is in the frame of the end would be carried twice. It must not throw, and gives finite numbers. Rays moved so that they meet nowhere make no point.
- The type of one measurement is `RecordedMeasurements['measurements'][number]`.
- `measurementsInPhotoFrame(measurements): RecordedMeasurements<'webxr'>`: the same with each `position` in raw WebXR. Ids, lengths, errors and sizes stay.

## Frames

- **`odometry-nue`**, what `measurementsOfRecording` gives: the tracking's own origin and heading (not real north) as they were at the end of the recording, with the axes in the order north, up, east. Points from before a relocalization are carried over.
- **The photos are not in that frame.** Recorded camera poses (`WalkCapture`), the calculated photo positions (`ar/photo-positions-file`) and a splat trained on either are in raw WebXR: x right, y up, z backwards. Drawn without `measurementsInPhotoFrame`, a line stands turned by a quarter about the upright. The type of `frame` keeps the two apart.
- **After a relocalization** the places fit the photos taken since. Each photo from before it stays in the frame of its own moment.
- **After a restart of the tracking or a reset of its origin** there is no correction: points and photos from before it both keep their old frame, so they still fit each other, but a length across it is `isUncertain`.

### How the splat page uses it

It reads the actions once for the photos and passes the same list on:

```ts
const lines = measurementsInPhotoFrame(measurementsOfRecording(actions));
```

Each `position` can then be drawn in the same group as the splat, without another turn. Where its photos have corrected positions, it also passes a `moveRay` that takes each ray the way of the photos around it in time. The page refuses a recording that holds a relocalization, a tracking restart or a loop closure (`preflightCaptureJoin`), so no place has to be carried back to an older photo. A reset of the origin alone is not recorded and not refused; points and photos taken on the same side of it still fit.

## Invariants and assumptions

- The result is what the recorder showed when the recording ended: the same reducers and the same view run, and undone, deleted and unfinished points are not in it.
- An action that is broken changes nothing; the other measurements stay. No measurement, or an old recording, gives an empty list.
- A measurement without a place is left out: its rays meet nowhere, or a damaged relocalization carries one of its points 1000 km or more away.
- The result is JSON: no class, no `undefined`, no number that is not finite.

## Tests

- `recording-measurements.test.ts`: the whole form, sizes, undone and deleted points, a relocalization, rays that stay and rays that all move alike, broken actions, any content of a file, and a point that lies where a photo of it looks.
- `measurements-replay.test.ts` of the RecorderApp: the same lengths as the live store that wrote the recording.
