# `world-trial.ts`

## Purpose

One world from the street to the whole Earth, a trial behind `?world`: when
the globe ([`world-globe.ts`](./world-globe.ts.md)) is loaded, drawn and put
to rest, how far the controls reach meanwhile, and the hands-off run out and
back (`zoomrun=<seconds>`). `main.ts` imports it only with the switch.

## Public API

- `createWorldTrial(options): WorldTrial`: `mode`, `runSeconds`, the view's
  `parts`, `requestFrame`, the globe's options and `loadGlobe`, which fetches
  the globe's code.
- `WorldDrawer`: what `BuildingView` calls: `driveCamera(atMs)` before the
  controls' update, `draw(atMs)` (false: the view draws its own frame),
  `wantsFrame()`, `tookCamera()`, `perfSection()`, `release()`.
- `WorldTrial` adds `start()` (the first load is done) and `whenDrawn(run)`
  (once the globe is drawn, or has failed; the orbit waits for it with
  `world=on`).
- `WORLD_TRIAL`: the waiting distance, the load's shortest and longest time,
  the run's turning point and hold.

## Invariants & assumptions

- **Nothing of the globe is asked for before it is wanted**: with `zoom` not
  before the camera is 2 km from its target, with `on` not before `start()`.
- **The stages** (`data-world` on the scene pane): `city`, `loading`,
  `globe`, `failed`. While loading, the globe is drawn under the city's own
  frame, so its tiles are asked for; it is shown once the terrain under the
  city is there, or after 20 s without it. The page shows "Loading the globe"
  and the controls stop at 6 km.
- Back under 1500 m (`zoom`) the city draws alone; the globe stays in memory,
  gets no updates and returns without a load.
- `release()` frees the globe; a load under way is then dropped.
  `BuildingView.suspend()` (AR) and `dispose()` call it. The 6 km limit holds
  again from there, so a view that was farther out comes back from AR at 6 km,
  over the city, until the globe is loaded again.
- **A globe that fails never takes the city down**: a failed import, a throw
  at creation or in a frame ends in `failed` with the city's own frames and
  its own zoom limit, and one `console.warn`. The renderer's target goes back
  to the canvas, as a throw between two passes leaves a texture there. When
  this file itself does not arrive, `main.ts` goes on without the trial.
- Beyond 4 km a drag turns the view in place of moving the map, the zoom is
  twice as fast, and the camera stays above the horizon. All of the controls'
  own values come back.
- **The run** begins after `start()`, waits at 2.5 km until the globe draws,
  goes to the whole Earth and back to the distance it began at. A gesture
  ends it (`data-zoomrun`: `waiting`, `running`, `done`, `stopped`). Time
  spent in the hold does not count, so the way out is as long as the link
  says.
- The perf log's `world` section holds the stage changes, the run's start and
  end and the crossings of 2, 4, 10, 100, 1,000 and 10,000 km with their
  times. No place.

## Examples

```ts
const world = view.setWorld((parts, requestFrame) =>
  createWorldTrial({
    mode: "zoom",
    runSeconds: 60,
    parts,
    requestFrame,
    globe: { anchor, sunMs, coarsePointer },
    loadGlobe: async () => (await import("./world-globe.js")).createWorldGlobe,
  }),
);
world.start(); // once the first load is done
```

## Tests

- `world-trial.test.ts`: no request before the camera is out or the load is
  done; the city drawn until the terrain is there, and the longest wait; the
  controls lent and given back; the way back with the globe kept; the release
  and the dropped load; a failed load and a throwing frame; the run's hold,
  its turning point and its end at the view it began with, with slow frames
  too, and a gesture that ends it.
- `playwright-tests/scene-frame.spec.js`, "one world to the whole Earth": no
  globe request without the switch or before the zoom-out; the city without this
  file; the whole way out
  and back in a browser.

No test data required.
