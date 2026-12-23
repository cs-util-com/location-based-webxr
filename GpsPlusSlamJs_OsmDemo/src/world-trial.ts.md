# `world-trial.ts`

## Purpose

One world from the street to the whole Earth, a trial behind `?world`: when
the globe ([`world-globe.ts`](./world-globe.ts.md)) is loaded, drawn and put
to rest, how far the controls reach meanwhile, and the hands-off run out and
back (`zoomrun=<seconds>`). `main.ts` imports it only with the switch.

## Public API

- `createWorldTrial(options): WorldTrial`: `mode`, `runSeconds`, the view's
  `parts`, `requestFrame`, the globe's options, the link's camera distance
  (`standAtM`) and `loadGlobe`, which fetches the globe's code.
- `WorldDrawer`: what `BuildingView` calls: `driveCamera(atMs)` before the
  controls' update, `draw(atMs)` (false: the view draws its own frame),
  `wantsFrame()`, `tookCamera()`, `perfSection()`, `release()`, and
  `afterFrame(atMs)` once the frame is drawn, whoever drew it (the fade below).
- `WorldTrial` adds `start()` (the first load is done), `bootEnded()` (the
  page's first refresh has ended, with a city or without one), `whenDrawn(run)` (once
  the globe is drawn, or has failed; the orbit waits for it with `world=on` and
  with a far link, whose address is written then) and `linkDistanceM()` (the
  link's distance while the camera is still to go there, which the page keeps in
  the address; undefined after a failure).
- `WORLD_TRIAL`: the waiting distance, the load's shortest and longest time,
  the time between two frames beside the first load, the run's turning point
  and hold.

## Invariants & assumptions

- **Nothing of the globe is asked for before it is wanted**: with `zoom` and no
  run not before the camera is 2 km from its target.
- **A link that will need the globe for certain loads it beside the first
  load**: with `on`, and with `zoom` and a queued run. Its code is fetched when
  the trial is made. Its frames, which build its programs and ask for its
  tiles, begin with the city's first houses, or at `start()` when none came:
  begun earlier they made the first houses come about half as late again. Until
  `start()` it draws a frame each `besideLoadFrameMs`, so the rest of the
  city's load keeps the processor. It asks for coarse land only (`setCoarse`)
  until `start()` and until it is shown, whichever is later, so the first land
  does not wait for the fine one. Its longest wait and
  its code's time limit count from `start()`, as the two share the line. A
  globe asked for again after AR, with the first load still under way, keeps
  all of this. Near the ground (`zoom`) it loads
  hidden and in silence: the stage stays `city`, with no label, until the
  camera is far enough out. The way out then needs no second load. With the
  browser's data saver on nothing is asked for early: `on` waits for `start()`,
  `zoom` for the way out.
- **A start that brings no city ends the wait too.** No `start()` follows it,
  so at `bootEnded()` without houses the globe loads as after `start()`. The run
  stays `waiting`, as the orbit does: a city may still come.
- **The stages** (`data-world` on the scene pane): `city`, `loading`,
  `globe`, `failed`. While loading, the globe is drawn under the city's own
  frame, so its tiles are asked for; it is shown once the terrain under the
  city is there, or after 20 s without it. With `zoom` it is shown from
  1500 m on until it was shown once, when it was loaded early, as nobody
  zoomed out for it. The page shows "Loading the globe"
  and the controls stop at 6 km.
- **No frame waits on a shader.** The globe's first frame after its load is
  left out (its creation was that frame's work). The next ones are
  compile-only ([`world-compile-ahead.ts`](./world-compile-ahead.ts.md)): the
  globe's whole frame, the fade's picture included, builds its programs
  without a draw, until the land has come (`landIn()`: its tiles bring programs
  of their own, seconds after the sky's) and the driver has linked them all
  (parallel compile where the browser has it), or the load's longest time is up. Then the globe's
  one-shot tables are drawn again (`redrawTables`), and the hidden frames and
  `ready()` decide as before. A program that does not link is a failure of the
  globe, so the city stays as it was. The perf log notes how many programs were
  compiled ahead and how many the first shown globe frame added (0).
- **The switch fades** ([`world-fade.ts`](./world-fade.ts.md)): in the frames
  before it, the old view's picture is kept (the city's while the globe loads
  hidden, the globe's under 4 km, the hand-over's top); the first frame of the new view gets it
  drawn over whole, thinning out over 0.25 s while the camera goes on moving.
  Both ways. `wantsFrame()` holds while it fades; a failure and `release()`
  free the picture.
- Back under 1500 m (`zoom`) the city draws alone; the globe stays in memory,
  gets no updates and returns without a load.
- **The link's distance** is applied once more after the globe's first frame,
  since the controls hold the camera at 6 km until then: not if the user moved
  the camera, a run drives it, or the view was released before. Only then are
  the callbacks of `whenDrawn` called, so an `orbit` circles at that distance.
- The ground's base colour ([`ground-base.ts`](./ground-base.ts.md)) follows the
  camera from here, before the globe stands too, so the switch to the globe
  changes no colour of the city. A failure and `release()` take it back.
- **The city's cloud shadows** are whole in every frame the globe does not
  draw; one that draws shares them out itself, and one that throws gives
  them back whole before the city draws.
- `release()` frees the globe; a load under way is then dropped.
  `BuildingView.suspend()` (AR) and `dispose()` call it. A run under way ends
  there as `stopped`, as no frames follow, and so does one still waiting. From
  there the controls let the camera no farther out than 6 km until the globe is
  loaded again; that is a limit, not the distance a view comes back to.
- **A globe that fails never takes the city down**: a failed import, one that
  has not arrived after 30 s, a throw at creation or in a frame ends in `failed`
  with the city's own frames and its own zoom limit, and one `console.warn`. A
  camera farther out than 6 km is brought back to 6 km, as that own limit may be
  none. The renderer's target goes back to the canvas, as a throw between two
  passes leaves a texture there. When this file itself does not arrive within
  5 s, `main.ts` goes on without the trial.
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
    runSeconds: undefined,
    standAtM: 30_000,
    parts,
    requestFrame,
    globe: { anchor, sunMs, coarsePointer },
    loadGlobe: async () => (await import("./world-globe.js")).createWorldGlobe,
  }),
);
world.start(); // once the first load is done
```

## Tests

- `world-trial.test.ts`: no request before the camera is out; a link that will
  need the globe: its code at once, its frames only with the first houses (or
  after a load without any), paced until the load is over and coarse until it is shown too, hidden
  near the ground, the longest wait from the load's end, nothing early with data
  saver on, nothing again after AR; AR in and out before the first load's end; a
  start without a city; the city drawn until the terrain is there, and the longest wait; the
  controls lent and given back; the way back with the globe kept; the release,
  the dropped load and the run it ends; a failed load, one that hangs, a
  throwing frame and the way back over the city; the run's hold,
  its turning point and its end at the view it began with, with slow frames
  too, and a gesture that ends it; the link's distance after the first frame,
  and not after a gesture; the city's cloud shadows, whole until the globe
  draws, after its release and after its failure; the ground's colours on the way and their return;
  the land that comes after the globe's own programs, built ahead too, and the
  longest wait without it; the switch: no draw waits on an unbuilt program and the first shown globe
  frame adds none, the fade both ways (its opacities), a program that does not
  link leaves the city unchanged, AR's release and the globe's return, and a
  load on the way out with data saver on (fake renderer with programs that link
  after some frames).
- `playwright-tests/scene-frame.spec.js`, "one world to the whole Earth": no
  globe request without the switch or before the zoom-out; the city without this
  file, refused or hanging; the whole way out and back in a browser.

No test data required.
