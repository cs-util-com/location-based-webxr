# globe-view.ts

- Purpose: the globe's view core, moved out of the design system's globe lab
  (`labs/globe/globe-lab.js`) as a pure refactor for the full-globe editor
  (afterwards the globe must look and perform exactly as before). It owns
  the renderer, the scene, the camera, the surface (`globe-surface.ts`),
  the sky pass (`globe-sky.ts`: the sun's disc, the stars, navy space), the
  clock (`globe-clock.ts`) that steps the sun and the clouds' drift, the
  world frame (`globe-frame.ts`), the drawing buffer's fit, and the frame
  in the lab's order. What a page draws or drives around that frame comes
  in through seams.
- Public API:
  - `globeViewFitM({ radiusM, fovYDeg, aspect })`: the distance from the
    Earth's centre (m) at which the globe fits that view with the view's
    margin, the very value `fitDistance()` reads after a frame at that
    size; for a page that places the camera before its canvas is laid out.
  - `createGlobeView(options)`: `canvas`; `fovYDeg` (the camera's field of view
    at creation); `settings()` (read every frame: `fovY`, `worldFrame`, `sky`,
    `space`, `holeColor`, `cloudDrift`, `cloudDriftFarKm`, `cloudWindMps`, the
    lab's hash values of those names); `solarPosition` (the framework's
    ephemeris, `gps-plus-slam-app-framework/geo/solar-position`, injected, a
    deliberate seam: the tests drive the sun with a fake that moves with the
    time, and the package's typecheck takes in only the framework's atmosphere
    modules, not its `geo/` ones); `stencil`, `reversedDepth` (the renderer's
    buffers); `mapLoader`, `band`, `fill` (the surface's); `liveClouds` (today's
    satellite clouds, `globe-live-clouds.ts`: `{}` for the real service; with
    them the clouds hold still, the drift offset 0 and `cloudDriftRate` 0);
    `cloudSeedRad` (where the fixed clouds start at the scene's instant, asked
    once at the first frame; without it the clock's seed, another sky every
    minute);
    `holdFullClouds` (while it says true, the cloud map's four large pictures
    wait and its preview shows: a page's own data first on the line);
    `seams`; `grade` (a name of `GLOBE_GRADES`, `globe-grade.ts`; fixed for the
    view's life); `quality` (a name of `GLOBE_QUALITIES`, `globe-quality.ts`;
    fixed for the view's life, `high` when not named); `borrowedRenderer` (the
    page's own renderer, lent: used as it is, so `stencil` and `reversedDepth`
    do not reach its buffers, and never disposed; its tone mapping, `autoClear`
    and clear colour are the view's until the page sets them again); for tests
    `createRenderer` and `monoNow`.
  - The view: `renderer`, `scene`, `camera`, `sky`, `globe`, `radius`,
    `quality`; `ecefCamera()` and `placeCameraEcef(position, quaternion)` (the
    one way a pose is read and written, through the frame); `frameTarget()`,
    `setFrameTarget(target | null)`, `recentreFrame()`; `placeView(view)`;
    `earthCentreWorld()`; `fitDistance()` and `refit()`; `startClock(setting)`,
    `clock()`, `sceneMs()`, `resetCloudDrift()`, `sunNow()`; `frame()`;
    `state()` (`frameAt`, `frameRecentres`, `siderealAngleRad`,
    `cloudDriftRate`, `cloudLonOffsetRad`: the clouds' longitude offset as last
    drawn, rad in [0, 2 pi), what a motion check reads); `dispose()` (the
    surface out of the scene and freed, the sky pass, the renderer unless it is
    borrowed; the page stops its loop first; a second call does nothing and
    `frame()` afterwards throws an Error; the WebGL context is not released,
    since three's `renderer.dispose()` keeps it, so a caller that reuses the
    canvas keeps that context).
  - `viewPoseEcef(ellipsoid, view)`: the ECEF pose of a Debug export's view
    (`lat`, `lng`, `altitudeKm` over the ellipsoid, `headingDeg` from north
    toward east, `pitchDeg` above the local horizontal). RangeError for a
    value that is not finite. The camera axes are written out (the right
    axis level at `cos h east - sin h north`, up = right x forward), not
    taken from `lookAt`: straight down or up lookAt has no up to cross with
    and its right axis came from rounding noise, so a camera falling
    straight down spun and tipped up to 180 degrees between frames (the
    Tour Viewer approach flicker, 2026-11-02). Exact at every pitch;
    straight down the heading turns the picture about the line of sight.
- The frame, in order:
  1. `seams.frameStart(now)`; with `seams.paused()` true, `seams.frameEnd`
     and nothing else (the recorder's refresh calibration).
  2. The fit, only when the canvas size changed or `refit()` was asked: the
     buffer's size, the camera's aspect, and the orbit distance that fits
     the globe at `settings().fovY` (`orbitDistanceToFit`, margin 0.1).
  3. `sunNow()`: the sun at the clock's instant, the clouds' offset into
     `uCloudLonOffset`, the sidereal angle.
  4. `seams.driveCamera(now)`, then `seams.update(now)` (the lab: the
     intro, the pin, the controls; then the relief's band, the city, the
     OSM map, the clouds, the air's per-frame state).
  5. The clear (magenta with `holeColor` 1, else black); with `sky` the sky
     pass (the sun, the stars turned by `celestialToWorld`, navy space by
     the Earth's angular radius), then `seams.afterSky()` (the lab's ground
     sky).
  6. `seams.beforeScene()`, the scene, `seams.afterScene()` (the lab: the
     speed dust around the scene; the depth, the cloud volumes and the
     atmosphere after it).
  7. `seams.frameEnd(now)`.
- Invariants and assumptions:
  - The world frame is a matrix on `globe.group` (`matrixAutoUpdate` off):
    ECEF to the target's local frame, or the identity in ECEF. A frame
    move keeps the camera's ECEF pose; `seams.frameChanged(target)` follows
    each real change (none when the target is the same). With
    `settings().worldFrame` other than 1 the world stays ECEF.
  - `recentreFrame()` moves the frame under a camera flown far from it
    (`frameRecentreTarget`) and never while `seams.gestureBusy()` is true.
  - The clock must be started (`startClock`) before a frame or `sunNow`;
    otherwise an Error. The lab starts it where it did before the move, so
    its instant is unchanged.
  - The clouds' offset is summed per frame at the altitude's rate (never
    rate x time, which jumps at a change of height); `resetCloudDrift()`
    seeds the next frame at the far rate x the drift time.
  - The renderer: antialiased, the named grade (`globe-grade.ts`; its
    default is ACES at exposure 0.47), `autoClear` off.
- Examples:

  ```ts
  const view = createGlobeView({
    canvas,
    fovYDeg: 50,
    settings: () => params,
    solarPosition,
    seams: { driveCamera: (now) => controls.update(), afterScene: () => {} },
  });
  view.startClock(params.clock);
  view.setFrameTarget({ lat: 46.948, lng: 7.4474 });
  view.renderer.setAnimationLoop(view.frame);
  ```

- Tests: `globe-view.test.ts` (Node, a fake renderer and canvas, the real
  surface with a stub map loader): `dispose`, a borrowed renderer that draws on
  after it, the live clouds holding the clouds still, the frame's order with the
  seams, the paused frame, the fit, the clear colour and the sky switch, the sun
  and the sidereal angle at the frame's instant (already set when `driveCamera`
  runs, with a fake sun that moves with the time), the drift, the frame move (a
  property over places and altitudes), the recentre and the gesture, `placeView`
  (the frame on the place, the camera on its pose, from a camera that started
  elsewhere), `viewPoseEcef` (its axes exact at every pitch, straight down and
  up included, over random places and along the approach path). The browser
  check is the lab's smokes and the reference-view screenshots
  (`GpsPlusSlamJs_DesignSystem/labs/globe/globe-reference-shots.smoke.spec.mjs`).

- The sea: `options.sea` (default on; `false`: none compiled, `view.sea` null),
  its waves from `GLOBE_QUALITIES[quality].sea`, on the drift clock (they move
  while a page holds the hour), stepped each frame right after the camera is
  placed. It stays off until it is handed a sky: `mountGlobeViewAir` does that,
  a page with its own air (the lab) calls `view.sea?.setSky(...)` itself.
  Without a named `quality` the view takes the fine pointer's tier, so a page
  that may run on a phone names one.
