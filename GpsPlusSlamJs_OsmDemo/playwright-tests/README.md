# E2E tests

Run with `pnpm run test:e2e` (never `npx playwright test` — the repo's timing
wrapper owns the invocation). `pnpm run test:e2e:headed` to watch it.

**Run it with `CI=1` when another checkout may be serving.** Without it the
config's `reuseExistingServer` takes whatever answers on port 5186, which in a
second worktree is the other checkout's dev server: the suite then tests that
code, and fails when that server goes away mid-run.

`CI=1` also turns on `forbidOnly` and switches the reporter to the CI pair
(`github` and `json`), so a failing run leaves no HTML report. Read the
trace instead: `CI=1` retries a failed test once (twice in the full tier),
and the first retry records it
(`trace: on-first-retry`), next to the failure's screenshot and video under
`test-results/`.

## CI lanes

On CI the suite runs as four parallel jobs, one per lane of `e2e-lanes.js`
(chosen by `E2E_LANE`; the config then matches only the lane's spec files). A
new spec file needs a lane there, and each lane needs at least one `@pr` test;
`tests/repo-config/e2e-pr-tier.test.js` checks both. Without `E2E_LANE` every
spec runs, as locally.

## Getting a visual record — `PLAYWRIGHT_CAPTURE=1`

By default artifacts are written **only on failure** (`screenshot: only-on-failure`,
`video: retain-on-failure`, `trace: on-first-retry`). Set `PLAYWRIGHT_CAPTURE=1`
and all three switch to unconditional, so a green run still leaves a screenshot
and a video per test under `test-results/`.

```powershell
$env:PLAYWRIGHT_CAPTURE=1; pnpm run test:e2e 2>&1 | Out-String
```

**Use it whenever you change anything that renders**, and then actually open the
images — the Read tool displays them. This is not a nicety: a green suite is
consistent with the entire 3D scene being blank, which happened when
`scene.environment` broke every `MeshStandardMaterial`. Nothing failed, so nothing was captured, so there was nothing
to look at — and when a test finally did fail, one glance at
`test-results/*.png` showed the cause that counter-based reasoning had missed
for days.

## What these assert, and why they are not unit tests

Every failure mode this demo has is **silent**:

- Leaflet paints all vectors into one shared `<svg>`, so a wrong paint order
  hides the grid under its own region outlines and nothing errors.
- A WebGL pane that renders nothing looks exactly like a pane with no buildings
  nearby.
- An OPFS path that never caches looks exactly like one that does, unless you
  count requests.

So the suite asserts what is **drawn** and what went **over the wire** — not
that a function returned. Two assertions here are the kind this repo has a scar
from skipping: the pixel-level canvas check (a status line built from the same
objects the presenter mutates is blind to render-wiring bugs) and the
request count across a reload.

## Offline by construction

Overpass, the Google-Sheet rule table and the OSM basemap are all intercepted in
`fixtures.js`. That is about **donated infrastructure** before it is about
determinism: the public Overpass instances allow roughly two slots per client
IP, recovering in ~30 s, and a CI suite hitting them on every push would be an
abuse rather than a flaky test.

Interception is at the **HTTP layer**, so `OverpassSource`, the parser,
`CachingSource`, the OPFS store, the index, the scorer, the region builder and
the mesh extruder all run for real. A seam inside the app would have been easier
and would have tested the seam.

**One trap worth remembering:** route patterns must match the **hostname**, not
a substring of the URL. `/overpass/` looks obviously right and intercepts the
app's own `overpass-source.js` module, which the browser then refuses for its
MIME type — leaving the app stuck on "starting…" with no other symptom.

## What every page opens with

`fixtures.js` adds pins to every address a test's `page` opens, each unless the
test names the key itself: a fixed date, no forests, no cars or birds (they never
stand still), one ground and one colour scheme, no building shadows, and `world=off`. So most tests see **the city without
the globe**, which
no visitor does: they measure the city's own frame, and the software renderer
needs seconds for a frame of the globe. A test about what a visitor gets adds
`look=app`, which leaves the look and the globe to the page.

## Positioning

The park fixture is centred ~2 km from the demo's default start, where the
working set overlaps none of it and every grid assertion would be vacuously
true of an empty map. `AT_FIXTURE` uses the app's `?lat=&lng=` override to stand
exactly on the data.
