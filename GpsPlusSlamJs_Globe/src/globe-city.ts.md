# globe-city.ts

- Purpose: the city in the globe's own scene: asks the city's worker (the
  lab's `labs/globe/globe-city-worker.js`) to build it from the Osm
  library, turns the reply into three.js objects with the library's
  `osm-h3/three` (`cityObjects`), and places them on the globe's
  Earth-centred group through `ecefFromCityAt` (`globe-frame.ts`: the
  frame at the target). A frame recentre therefore moves nothing.
- Public API: `createGlobeCity(options)` with `GlobeCityOptions`:
  - `parent` (the lab passes `globe.group`), `ellipsoid`;
  - `createWorker()` (required): makes the city's worker, on the first
    load and again after one failed. The lab's is a literal
    `new Worker("/w/labs/globe/globe-city-worker.js", { type: "module" })`
    so the lookdev builder finds it;
  - `loadCityThree()` (required): the library's three.js entry, asked for
    once with the first city drawn and its promise kept. The lab's is
    `() => import("osm-h3/three")`, so its boot graph stays
    free of the Osm library (`build-lookdev.test.mjs`) and this package
    needs no dependency on it;
  - `roads` (default true) draws the roads and paths; `roadLiftM` (2) lifts
    them along the city's up and `roadOffset` (0, off) sets a polygon
    offset pulling them forward in depth: they drape on the library's
    heights, the relief's source and zoom but not its drawn mesh;
  - `buildingLight` (default `GLOBE_BUILDING_LIGHT`, 3) sets the
    colour of every building's material (the library's
    `userData.cityLayer = "buildings"` meshes, not its picking marker
    `solid`), so their vertex colours are multiplied by it; roads and
    trees keep 1. RangeError for one that is not a positive finite number. Why:
    the library's building chunks carry LINEAR vertex colours, which are correct
    but darker, so each consumer raises its light instead. OsmDemo raises an
    env-map intensity on its buildings (`BUILDING_SKY_LIGHT`); the globe has no
    environment light, so its lever is this gain on the building material alone,
    not the grade's exposure, which would also brighten the relief, the sea and
    the sky. 3 is the swept value closest to the building luma before the linear
    colours (median 175 and mean 179 against 181 and 178; 3.5 gives 185 and 187,
    2.5 gives 162 and 169);
  - `heightsUrl`: the relief's height source, passed to the worker with
    every load so the city stands on the heights the ground is drawn from;
    checked by `cityHeights`, RangeError for a template it cannot read; the
    worker reads AWS Terrarium without it;
  - `deepHeightsZoom`: the deepest zoom the relief draws from that source
    where the source has it (Mapterhorn: 14), posted with every load as
    `deepZoom`; the worker reads the city's heights there when every
    height tile of the window answers, else at the load's zoom (the
    city reply's `counts.heightsZoom` says which); RangeError for one
    that is not an integer 1-15; without it the load's zoom is read;
  - `createWater(root)`: makes the drawing of the city's exact water under its
    root (`createReliefWater`, `city/relief-water.ts`). Only with it the worker is
    asked for water (`water: true` in the load message); the lab leaves it out;
  - `now` (default `performance.now`): the clock of the arrival fade and
    of `mainMs`.

  It returns a `GlobeCity`:
  - `root`: the city's group, on `parent`, `matrixAutoUpdate` off (its
    matrix is `ecefFromCityAt` at the target);
  - `load({ lat, lng }, { zoom, fresh? })`: loads and builds the city at a
    place, its heights at the relief's zoom (one load is the warm-up and
    the build), and returns a `GlobeCityLoadHandle` in the old arrival
    prefetch's shape: `progress()` (the first delivery's jobs, the
    library's `landingProgress`: the flight lands once the first ring is
    in while the outer rings keep loading; frozen at an abort), `done`,
    `finished` (resolves `{ outcome, counts, ... }` once every job was
    tried once), `stats()` (`{ counts, inFlight, bytesStored }`) and
    `abort()` (stops the worker's load, posted only for the current one).
    The same place while its load runs or ended without an abort or a
    failure returns that load (no second download) unless `fresh` (a new
    flight: a new load, which reads what is stored as warm); another place
    supersedes, and the superseded load settles `aborted`. The city is
    drawn at each delivery (the first ring, then all, then a retry's),
    replacing the last; the arrival fade runs once per place. RangeError
    for a target that is not finite or a zoom that is not an integer 1-15.
    A worker that errors is terminated, its load settles `unavailable` and
    ends, and the next call makes a new one;
  - `abort()`: stops the current load wherever it is (its first pass, or
    its outer rings and retries after the first pass settled): the worker
    is told, the load's outcome reads `aborted`, nothing the worker still
    sends is built (a reply already posted, or one met while the three.js
    entry loads, is dropped), and the place is loaded again when next
    asked for. A city already drawn stays; a load that was still running
    leaves the phase `idle`. Nothing before a load or after one ended. A
    view that hides its city calls it (the globe editor's toggle). The
    handle's own `abort()` does the same for a load that has not settled
    (a flight stops pacing on it); once settled, the outer rings are the
    city's to stop;
  - `setFade(0..1)`: 0 hides the city, 1 draws it whole, between a
    dithered share (`alphaHash`: a transparent fade would reorder the
    city against the relief and the clouds), times the city's own fade-in
    over `CITY_ARRIVAL_FADE_MS` (1.5 s) from its arrival. RangeError
    outside 0-1;
  - `follow(camera)`: once per frame, before the ground is drawn: the water's
    clock, its range and the cut in the relief go by the camera. Nothing
    without `createWater`;
  - `state()`: a `GlobeCityState`: the phase (`idle`, `loading`, `ready`
    or `failed`), `target`, `stage`, `counts`, `groundM`, `objects`,
    `mainMs` (the main thread's time turning a delivery into three.js
    objects), `message`, `water` (the last water's `triangles`, `jets`
    and `buildMs`, or `failed` with the reason), `fade`, `shown` and `load` (the current load's
    outcome, `ended` (true once the worker said `finished`, after its
    retries, or failed: no later stage can arrive), delivered stages,
    counts and progress; the recorder's fixed-view settle waits for
    `ended`);
  - `dispose()`: frees the city's own geometry and materials (never the
    trees' shared ones, `disposeCityObjects`), takes the root off its
    parent and ends the worker. A delivery, its water or a failure that still
    waits for the three.js entry then draws nothing.

- `keyOf({ lat, lng })`: the target's key `"lat,lng"`, one city load per
  key; `globe-city-step.ts` keys its warm-up on the same string.
- The worker's messages (data from a worker): `progress` (`counts`,
  `progress`, `landing`), `settled` and `finished` (`outcome`, `counts`),
  `city` (`ok`, `message`, `stage`, `buildings`, `trees`, `roads`,
  `counts`, `groundM`), `water` (`ok`, `water`, `buildMs`, `message`). A reply whose `id` is not the current load's, or
  that is not an object, is ignored (superseded).
- Invariants & assumptions:
  - A failed build (a gap in the heights, a worker error, the three.js
    entry not loading) leaves no city drawn, an older place's included,
    and says why in `state().message`; nothing is drawn on the ellipsoid
    or on invented heights. The lab asks again after 10 s, three times at
    most (`globe-city-step.ts`).
  - A delivery's water is shown after its city is drawn, whichever came first,
    and shares its fade. The same place keeps its water until the next has come;
    another place's city takes it away. Water that failed leaves the city.
    A city that failed, as when three.js did not load, shows no water.
    Water alone is a city too: a place with no building, road or tree is drawn
    for it.
  - The tree material is shared by every city, so its dither follows the
    one city's fade.
  - Every city object is a mesh (the library's `cityObjects`); a road has
    one material.
  - The three.js entry's promise is kept per city (it was per module in
    the lab; the lab makes one city, and the browser caches the import).
- Examples: see `labs/globe/globe-lab.js` (`city`, `cityKm`) in the design
  system:

  ```ts
  const city = createGlobeCity({
    parent: globe.group,
    ellipsoid: globe.tiles.ellipsoid,
    createWorker: () =>
      new Worker("/w/labs/globe/globe-city-worker.js", { type: "module" }),
    loadCityThree: () => import("osm-h3/three"),
  });
  const handle = city.load({ lat: 46.948, lng: 7.4474 }, { zoom: 12 });
  ```

- Tests: `globe-city.test.ts` (recording fakes of the worker, the
  three.js entry and the clock: the messages posted, reuse and
  supersession, the handle's pacing, settling and abort, the objects
  placed at the frame with the roads lifted and offset, the building
  light on the buildings alone and its refusals, the dithered
  arrival fade, failures and a crashed worker, the water asked for, shown, kept
  and faded, alone in a place, dispose, also with a delivery waiting). The buildings
  themselves are the design system's `labs/globe/globe-city.smoke.spec.mjs`
  (the roads and walls drawn at Lucerne from routed fixtures; the city at
  Bern from a link: built from 26 fixture buildings, every corner within
  1.5 m horizontally of an independent ECEF computation, 0.53 m at
  2.4 km; not drawn at 40 km and a dithered half at 25 km).
