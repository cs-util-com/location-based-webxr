# globe-editor-look.ts

## Purpose

The editor on the globe view (`editor3d-globe.ts`), its look and its
per-frame rules, kept pure (no WebGL): the view's settings, the first view
at street level, which carrier draws the ground at an altitude, which
objects the visibility rules hide this frame, an aimed view at an object,
and a camera pose read back as a view.

## Public API

- `GLOBE_EDITOR_LOOK` (frozen): `fovYDeg` 50, `backM` 30, `eyeM` (the
  globe's eye height), `reliefCeilingM` 25,000 (over it `centre()`
  names no place; declared, not measured), `aimPitchDeg` -30, `aimRadii` 3.
- `globeEditorSettings({ windMps }?)`: the view's settings (world frame
  follows the target, sky on, the lab's navy space, no debug hole colour,
  the globe's cloud drift law with the wind floor `windMps`, the link's
  `cloudWind`; without it the globe's own). Frozen; RangeError for a
  wind that is not finite and at least 0.
- `streetView(centre, groundM)`: `backM` south of the centre, `eyeM` over
  `groundM`, facing north and down at the centre's ground. RangeError for a
  value that is not finite.
- `globeHidden(objects, was, knobs, selected)`: the hidden stations and
  codes. Size first (`sizeShown`, with hysteresis through `was`), then
  crowding over the stations still shown and on screen (`crowdedPins`). The
  selected station never hides. RangeError from the rules for a knob out of
  range.
- `aimView(place, heightM, radiusM)`: a view looking down at the place from
  the south at `aimPitchDeg`, `aimRadii` x radius away (`backM` at least).
  RangeError for a value that is not finite or a negative radius.
- `daylightStartMs(nowMs, lng)`: the instant the globe view's clock is held
  at by default - the mean solar noon of `lng` on the UTC day of `nowMs`
  (12:00 UTC less 4 minutes a degree east), so the editor opens in
  daylight whatever the hour. RangeError for a value not finite or a
  longitude outside [-180, 180]. The test sweeps eight longitudes and four
  months at 48 degrees north: the sun stands above 15 degrees in each (the
  equation of time moves true noon by at most about 16 minutes, a few
  degrees of the sun's height at most). Above the polar circle in winter
  the noon sun stays below the horizon (polar night): the view then opens
  dark, as it should; nothing here moves the clock to find a light hour.
- `steppedView(pose, key, aboveGroundM)`: the view an arrow key steps to
  (the routing table's `camera-step`): Left and Right turn the heading
  `turnStepDeg` (15) in place, Up and Down move along the heading at the
  same altitude by `moveShare` (0.25) of the height over the ground,
  `moveMinM` (2 m) at least. Where a degree of longitude is under 1 m long
  (within about 60 m of a pole) the longitude stays. RangeError for a height not finite or below
  zero. The step values are declared, not tuned on screen. Type `StepKey`.
- `viewPoseOf(ellipsoid, pose)`: the inverse of the globe's `viewPoseEcef`;
  heading in [0, 360). Straight down or up (the line of sight within 1e-6
  of vertical) the heading is read from the camera's level right axis, the
  picture's turn about the line of sight, so a view placed straight down
  reads back with its heading.
- Types `GlobeObjectOnScreen`, `GlobeHiddenSet`.

## Invariants & assumptions

- Metres turn into degrees with the ellipsoid's own factors at the view's
  latitude (`metresPerDegreeAt` of `osm-h3`), the ground taken as flat: fine
  for tens of metres to kilometres.
- The carrier thresholds are a look to tune on screen, not a measurement.

## Example

```ts
view.placeView(streetView({ lat: 48.1, lng: 11.6 }, 515));
hidden = globeHidden(onScreen(), hidden, knobs, selectedStation);
```

## Tests

`globe-editor-look.test.ts`: the street view's geometry, the settings, the
carrier's band, the size and crowding rules with their hysteresis and the
selected station, the aimed view on its line of sight, and the pose round
trip through `viewPoseEcef`.

## `lookFromView`

- `lookFromView(at, ahead)` gives the globe view pose of a camera standing at `at` and looking at `ahead` (both `{ lat, lng, heightM }`): heading and pitch from a flat-earth reading of the short step between them, altitude `at.heightM / 1000` km. Throws a RangeError when either is not finite. Used by the globe view's `lookFrom`; the globe's own limits may still hold the camera above the ground.
