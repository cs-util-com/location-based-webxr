# globe-target.ts - where the globe turns to

- Purpose: globe plan 2026-09-26-0539 §7.5, M2. The target for the intro's
  turn: from the URL, from a GPS fix, or a fallback once the wait for a fix
  has run out. Phase 1 has no GPS (DEC-PRG-10), so the lab passes
  `fix: null`.
- Public API:
  - `LatLng` - `{ lat, lng }` in degrees, WGS84.
  - `GLOBE_FALLBACK_TARGET` - OsmDemo's opening frame, Central Park
    (40.7677, -73.9807), frozen. Phase 5 injects OsmDemo's own start
    position and this literal goes.
  - `parseLatLngText(text)` → `LatLng | undefined`. One `"lat,lng"` token;
    spaces around each number are allowed. Anything else is `undefined`:
    null, empty or whitespace (the `Number("")` is 0 trap), a missing half,
    more than two parts, non-decimal forms (hex, `Infinity`, `NaN`) and
    values outside ±90 / ±180. -0 reads as 0.
  - `GlobeView`, `parseViewText(text)` and `formatViewText(view)`
    (volume-cloud plan §16): a camera pose as one
    `"lat,lng,altitudeKm,headingDeg,pitchDeg"` token, the Debug export's
    `link`. Parsing follows `parseLatLngText` (any malformed part reads as
    `undefined`), with the altitude above 0 and at most 50,000 km, the
    pitch in ±90 and the heading wrapped into [0, 360) by the framework's
    `normalizeBearingDeg`, so an in-range heading comes back exactly as
    written (12.3 stays 12.3). Writing keeps 5
    decimals of the place, the metre of the altitude and 0.1 degree of the
    angles; a written view reads back within that (property-tested).
  - `chooseGlobeTarget({ url, fix, fallback, fixWaitExpired })` →
    `{ target, source }`, with `source` one of `url`, `fix`, `fallback`,
    `waiting`. Precedence: url, then fix, then the fallback only once
    `fixWaitExpired`; before that `{ target: null, source: "waiting" }`.
- Invariants: `target` is null exactly when `source` is `waiting`; a
  parsed target is always in range.
- Shared-helper rule: OsmDemo's `?lat=&lng=` parser (`start-position.ts`) reads a
  different input form. If phase 5 wants `?at=` in OsmDemo, it reuses this
  parser rather than adding a third.
- Tests: `globe-target.test.ts` (examples, the absent cases, an in-range
  heading read exactly, a round-trip and a never-out-of-range property, the precedence table, and a property
  over all inputs).
