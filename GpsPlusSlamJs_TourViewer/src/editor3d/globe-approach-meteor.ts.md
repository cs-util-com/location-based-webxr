# globe-approach-meteor.ts

## Purpose

The editor's approach flight on opening a tour in the globe view: the
globe package's own meteor (the pin flight of the globe lab), from high
above down to close to the tour, on the editor's camera. It is the
`ApproachDriver` that `globe-approach-run.ts` drives. One set of rules
with the lab: the trajectory, its pace and its landing all come from
`gps-plus-slam-globe/view`
(`createGlobeApproach`, `createGlobeLandingFlight`, `createApproachDrive`,
`PIN_FLIGHT`, `METEOR_PACE`, `pinEnd`); this file wires them to the
editor and sets the clock they run on, so the whole flight lands within
`APPROACH_MS`.

## Public API

- `APPROACH_MS` - 15,000: the longest the approach may last (page ms), from
  its second frame to its landing.
- `MeteorKnobs` - `meteorDeg` (entry angle below the tour's horizon, deg),
  `meteorLandDeg` (landing angle, held over the final stretch, deg),
  `landAglM` (landing height over the tour's ground, m), `startKm` (start
  height over the ellipsoid, km, or null: the lab's zoom-out distance).
  Read from the link by `globe-switch.ts`.
- `meteorStartAltitudeM({ radiusM, fovYDeg, aspect, startKm })` - the
  start height (m over the ellipsoid): `startKm` when the link names one,
  else where the globe lab's intro zooms out to,
  `globeZoomOutLimitM` at `GLOBE_INTRO.maxKm` (50,000 km from the centre)
  and at least twice the fit (`globeViewFitM`) at that view: about
  43,600 km on a 16:9 screen, about 60,600 km on a portrait phone. An
  aspect that is not a positive number reads as 16:9.
- `createMeteorApproach(deps): ApproachDriver` with
  - `ellipsoid` - the globe's ellipsoid;
  - `view` - the globe view's `camera`, `ecefCamera`, `placeCameraEcef` and
    `fitDistance` only (never its frame);
  - `controls` - `{ release() }`, released when the landing takes over;
  - `tour` (`{lat, lng}`, deg) and `groundM` (its ground, m over the
    ellipsoid; non-finite or negative reads as 0, as the flight needs: a
    tour below the ellipsoid, at the Dead Sea, lands over the ellipsoid);
  - `knobs` - `MeteorKnobs`;
  - `reliefGroundM(place)` - the relief's finest ground there, or null;
  - `reducedMotion` - a cut to the end view, no flight;
  - `aspect` - the view's aspect as the page expects it at the first frame
    (the start is placed before the canvas is laid out);
  - `resetSpeed` (optional) - restarts the speed streaks where the flight
    places the camera (a teleport, not a speed);
  - `durationMs` (optional, the page's checks) - the whole
    flight's length instead of `APPROACH_MS`;
  - `now` (optional) - the page clock, default `performance.now`.
- The returned driver: `durationMs` (0 under reduced motion, else the
  asked length or `APPROACH_MS`), `start`, `drive` (true only while the
  flight approaches or descends), `retarget` (whether it took the place),
  `takeOver`, `bar` (see
  `globe-approach-run.ts.md`).
- `isFlyingPhase(phase)` - true for `approaching` and `descending` only.

## Invariants & assumptions

- **One continuous trajectory.** The camera is placed out on the meteor's
  line (30 degrees south of the tour, at `meteorStartAltitudeM`) before the first
  frame; the flight enters at `meteorDeg` and steepens monotonically to
  `meteorLandDeg`, which it holds over the final stretch, and lands
  `landAglM` over the ground (so about `landAglM / sin(meteorLandDeg)` from
  the tour). No settle and no tilt of the editor's own.
- **It lands on time.** The flight lands within `APPROACH_MS` of its second
  frame (the first compiles the shaders, and its stall is no part of the
  flight) from every start height and waits for nothing that loads: relief,
  street map and stations stream in, also after the landing. It uses
  the time: it lands no earlier than a second before.
- **Paced as in the globe, on its own clock.** The flight keeps its slow
  first pace for 2 s of its clock (the frame over that moment is flown in
  two steps, so a long frame there does not land it late), then flies the
  lab's meteor pace (`METEOR_PACE`: a 5 s lag in two stages, an S-curve
  with no jerk at its start). That takes up to 21.7 s, so the clock starts at about 2.3 times
  the page's pace, high above where it does not show, and slows evenly to
  0.6 at the landing, where the view turns down to the tour; an evenly fast
  clock turned the view faster than the lab's 10 degrees a second. After
  the landing's time (a pick made the flight longer) the clock eases to the
  page's own pace.
- **The frame is never set here.** Only `placeCameraEcef` is called; the
  view's frame follows through its own recentring: the frame is no
  longer moved per frame.
- **Reduced motion** places the flight's end camera (as it would land with
  the tour loaded) on the first frame and lands.
- **Retarget** starts a new leg from the camera as it is: position,
  direction and speed stay continuous. A retarget during the flight lands
  at the meteor's landing (its angle and `landAglM`), whatever the
  selection's size; once landed, the same action frames the selection by
  its radius. The meteor's landing is one rule. The flight takes no leg onto
  ground its camera stands close over (`PIN_FLIGHT.raisePerHeight`, and the
  landing's height at least): with the defaults ground 10 m higher from about
  14.0 s, 2 m higher from about 14.3 s. `retarget` then returns false and the
  flight goes on to where it went.
- **A leg takes its time by its length.** Under about a kilometre the flight
  plans a leg to brake from the camera's speed, and just before the landing
  the camera is almost at rest: 400 m took 42 s more picked at 14.3 s, and
  20 m a minute at 14.65 s, the stations hidden meanwhile. A leg planned
  for longer than 2 s plus 0.65 s per unit of its path's length
  (`geodesicLength`) runs its clock faster:
  - the pace grows and falls by at most 3.4 % a frame at 60 Hz, and by no
    more than keeps the view's turn at 8 degrees a second, so a leg to the
    side waits for its turn. It never slows a leg under its own pace: a turn
    the flight itself plans faster stays as it is;
  - a leg flown at the flight's own cruise is planned for less than that and
    keeps its time, and so does the flight without a pick;
  - it is worked out again when the flight is planned anew (another pick, the
    relief's ground).
  - Swept over picks from 13.5 s to the landing and 20 m to 2 km, the longest
    remaining flight is 10.6 s straight ahead (at 2 km, its own cruise) and
    16.0 s over all bearings; the flight's own plan alone takes 60.9 s. With
    the 0.65 s at 0.45 to 0.9, the 2 s at 1 to 3, the pace's gain at half to
    one and a half times and the turn at 6 to 10 degrees a second it stays
    between 8.7 and 10.8 s ahead and 15.3 and 16.9 s over all bearings;
    under 0.65 s it also hurries the legs at the flight's own cruise.
- **Takeover** stops the flight for good: `drive` returns false and places
  nothing (the approach's "user" phase is never driven).
- **The bar** reads the height over the ground on a log scale, from the
  start height to `landAglM`: 0 at the start, 1 at the landing, only
  rising as the camera falls.
- The defaults (`globe-switch.ts`): 20 degrees in (the lab's default is
  30), 50 out (inside 45-60), 150 m over the ground (about 200 m from the
  tour: its pins and rings fill the view), from the lab's zoom-out
  distance (the whole Earth in view at every aspect; it was 8,000 km, where
  the Earth filled the screen).

## Examples

```ts
const driver = createMeteorApproach({
  ellipsoid,
  view,
  controls,
  tour: { lat: 48.137, lng: 11.575 },
  groundM: 519,
  knobs: { meteorDeg: 20, meteorLandDeg: 50, landAglM: 150, startKm: null },
  aspect: innerWidth / innerHeight,
  resetSpeed: () => dust.reset(),
  reliefGroundM: () => null,
  reducedMotion: false,
});
const run = createApproachRun({ box, driver, reducedMotion: false });
// each frame: run.drive(now); run.step(now, altitudeKm);
```

## Tests

`globe-approach-meteor.test.ts` (a stand-in view whose `placeView` and
`setFrameTarget` must never be called), swept over Marienplatz, a
high-latitude goal and a goal across the date line, times three knob
settings (the defaults; 20 to 60; 30 to 45 from 65,000 km): the landing
within the chosen distance, the angles at the entry and the landing, a
bounded turn rate, the speed from one frame to the next bounded over the
whole flight (below 1.08), the first placement on the line, the landing
within `APPROACH_MS` (six start heights at every place and aspect, the
corners of the link's ranges, the relief's ground coming early, late or
never, four frames a second, long frames at the start), the flying phases,
a tour below the ellipsoid, the checks' clock, the reduced-motion cut, the
takeover, retargets kept continuous (one below the bend; the frame before
a retarget is the plain flight, held to its 10 degrees a second), a pick
just before the landing (its time over pick times, distances and bearings,
its turn, its speed through another pick), a pick not taken on higher
ground, the bar, the start at the lab's zoom-out distance
at four aspects (phone portrait and landscape, desktop, square: at least
the fit and the intro's distance, the speed bound kept), the `startKm`
override and the streaks' reset. `globe-approach-meteor.property.test.ts`: over
aspects and fields of view, the derived start is never inside twice the
fit nor nearer than the intro's distance, no nearer on a narrower view,
an override is taken as it is, a bad aspect reads as 16:9, and the
flight lands on time at any frame intervals up to a second.
`editor3d-globe.test.ts` lands the view's flight on time with the relief,
its settling or the stations still missing.
`playwright-tests/editor3d-globe-approach.spec.js` covers it in the page,
including the frame moved only by its recentring.
