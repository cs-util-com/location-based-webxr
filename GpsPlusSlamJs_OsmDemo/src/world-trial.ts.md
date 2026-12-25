# `world-trial.ts`

## Purpose

One world from the street to the whole Earth, around the city: when
the globe ([`world-globe.ts`](./world-globe.ts.md)) is loaded, drawn and let
go, how far the controls reach meanwhile, and the hands-off run out and
back (`zoomrun=<seconds>`). The city is never drawn alone unless the globe
fails.

## Public API

- `createWorldTrial(options): WorldTrial`: `runSeconds`, the view's
  `parts`, `requestFrame`, the globe's options, the link's camera distance
  (`standAtM`) and `loadGlobe`, which fetches the globe's code. The fetch
  starts in the call.
- `WorldDrawer`: what `BuildingView` calls: `driveCamera(atMs)` before the
  controls' update, `prepareCity()` before the frame's haze (the city's new
  materials get the world's patch), `draw(atMs)` (false: the view draws its own
  frame), `wantsFrame()`, `tookCamera()`, `drawsAlone()` (the city does not draw
  the next frame itself, so its own shaders are not waited for),
  `globeTookPart()` (the globe was drawn, loaded or failed in the last frame, so
  its time says nothing about the city's forests), `showsCity()` (the last one
  had the city), `perfSection(firstBuildingAtMs)`, `release()`,
  `placeChanged()` (the scene stands at another place now), and
  `afterFrame(atMs)` once the frame is drawn, whoever drew it (the fade below).
- `WorldTrial` adds `start()` (the first load is done), `bootEnded()` (the
  page's first refresh has ended, with a city or without one), `whenDrawn(run)`
  (once the globe is drawn with the city in it, or has failed; the orbit waits
  for it, and so does a far link, whose address is written then) and
  `linkDistanceM()` (the link's distance while the camera is still to go there,
  which the page keeps in the address; undefined after a failure).
- `WORLD_TRIAL`: the waiting distance, the load's longest time,
  how long the first picture and the city wait for the land, the time between
  two frames beside the first load, and the run's turning point.

## Invariants & assumptions

- **The city is never drawn alone**: not while the globe loads, not
  with houses on screen, with the data saver on or after AR. The stage is
  `loading` from the start, every frame before the globe's first is the plain
  picture (`drawsAlone()` is true), and the globe is asked for at once at every
  distance. After AR it comes back whole, with the city in it. The city alone
  shows only when the globe has failed, and the label says so.
- **The stages** (`data-world` on the scene pane): `loading`, `globe`,
  `failed`. While it loads, the globe draws frames nobody sees, so that its
  tiles are asked for. The page shows "Loading the globe" and the controls stop
  at 6 km.
- **After a change of place nothing of the old one is drawn.** The held ground
  and houses are the old place's until the worker answers, and stood at the new
  one for seconds. So the globe starts over there as at the page's start, with
  the plain picture and the label: the new land, then the city once another
  ground is held (20 s at most, and at once when a place has no heights). From
  beyond 4 km the globe stays on screen in its own picture.
- **The Earth comes before the city**: the city's data takes longest of all to
  come. The world is built up in three levels:
  - **0, the globe's own picture**, land without heights: the first picture
    from beyond 4 km, where it is the whole view. It is shown once the bundled
    first look (over 2,000 km up) or the coarsest satellite tiles in view are
    in. Nearer to the ground it is one blurred colour at the wrong height, so it
    is used there only when the land has not come after 6 s. Land that is in
    by then is kept, however long the programs take.
  - **1, with the land's relief**: the first picture from 4 km in, and the next
    step from farther out, once the land around the place is in.
  - **2, with the city in it**, once it has houses and its ground, and the land
    under them is drawn whole. Houses in the globe before their land would float
    over it; after 5 s without the land, or without the city's own heights, they
    come all the same. The 5 s count only where the camera is low enough for the
    city to be shown, and begin again when it comes back.

  Each step is compiled ahead under the frames that show the level before it
  (two frames at least, for both of the near scene's orders) and fades in. When
  the first load is over before the globe is ready, nothing is built up:
  the globe comes whole. A step whose
  programs never report ready comes after 20 s (`maxLoadMs`), as the first
  picture does; the driver then finishes them in that frame.

- **Until the Earth's first picture the page shows a plain one**
  ([`world-start.ts`](./world-start.ts.md)): sky and a round Earth in the land's
  colour, from the link's distance, under the label. It needs no download and is
  the one small program the page waits for.
- **What goes first on the line, and why.** The
  globe's code is fetched beside the worker's start (`main.ts`), its few coarse
  pictures and the coarse land (`setCoarse`) as soon as it is made: together
  they are small, and they are the first thing to look at. The city's own data
  is asked for by the worker at the same moment as without the globe and waits
  for none of it. Fine land waits until the
  city is in the picture (or, beyond 32 km, on the page), as it is large and
  would share the line with the city's data tile. It does not wait for
  `start()`: the cells around the city take up to minutes more, and the land
  stood blurred for as long, with a coast in steps. For the processor the globe draws at full speed only until its first
  picture and during a step or a run; otherwise a frame each `besideLoadFrameMs`
  until `start()`. The shown Earth is drawn in every frame a moved camera asks
  for: it is the whole picture, and would move in steps under the hand.
- **The longest wait** of a load beside the first one counts from `start()`,
  and so does the time limit of the globe's code, as they share the line. Two
  cases do not wait for `start()`, as the page would else show no Earth for the
  whole first load: level 0 counts from its beginning (a base picture may have
  failed for good), and level 1 from the moment its land is in (a program may
  never report ready). With the camera at rest the first picture therefore
  comes within about 26 s after the globe was made.
- **The browser's data saver changes nothing here.** The city alone is no view
  of its own, so waiting would leave the page with the plain picture and save
  nothing.
- **A start that brings no city ends the waits too.** No `start()` follows it,
  so `bootEnded()` without houses is the end of the first load: full detail,
  full speed, the longest wait counted, and the city's own ground in the
  picture, as a city may still come.
- **No frame waits on a shader.** The globe's first frame after its load is left
  out (its creation was that frame's work). The next ones are compile-only
  ([`world-compile-ahead.ts`](./world-compile-ahead.ts.md)): the globe's whole
  frame, the fade's picture included, builds its programs without a draw, until
  what the level shows has come (`loaded()`: the land's tiles bring programs of
  their own, seconds after the sky's) and the driver has linked them all
  (parallel compile where the browser has it), or the load's longest time is up.
  Then the globe's one-shot tables are drawn again (`redrawTables`), and the
  hidden frames and `ready()` decide as before. A program that does not link is
  a failure of the globe, so the city's own frames follow. The perf log notes
  how many programs were compiled ahead and how many the first shown globe frame
  added (0).
- **Every step fades** ([`world-fade.ts`](./world-fade.ts.md)): in the frames
  before it, the old picture is kept; the first frame of the
  new one gets it drawn over whole, thinning out over 0.25 s while the camera
  goes on moving. `wantsFrame()` holds while it fades; a failure and
  `release()` free the picture. After the last step no picture is copied.
- **The 6 km limit has a metre of play**: a camera held at the limit measures a
  hair more than 6 km, and must not lose the houses for it.
- **The link's distance** is applied by the globe before its
  first frame, so that it loads what is looked at (the controls then reach that
  far too), since the controls hold the camera at 6 km until then. Not if the
  user moved the camera, a run drives it, or the view was released before. The
  callbacks of `whenDrawn` are
  called once the camera stands there and the city is in the picture, so an
  `orbit` circles at that distance.
- The ground's base colour ([`ground-base.ts`](./ground-base.ts.md)) follows the
  camera from here, before the globe stands too. A failure and `release()` take
  it back.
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
  camera that looks past the city's ground (its outer part's 5.6 km while no
  heights are there) looks at the ground's middle instead,
  from the same side, and one farther out than 6 km is brought back to 6 km, as
  that own limit may be none. The renderer's target goes back to the canvas, as a throw between two
  passes leaves a texture there.
- Beyond 4 km a drag turns the view in place of moving the map, the zoom is
  twice as fast, and the camera stays above the horizon. All of the controls'
  own values come back.
- **The run** begins once the globe is shown, goes to the whole Earth and back
  to the distance it began at, and stands still while the land of a new place
  is still to come. A gesture ends it (`data-zoomrun`: `waiting`,
  `running`, `done`, `stopped`).
- The perf log's `world` section holds the stage changes, the run's start and
  end and the crossings of 2, 4, 10, 100, 1,000 and 10,000 km with their
  times. Before them it gives the time of the first globe picture and of the
  first frame with a building, what was downloaded
  ([`world-cost.ts`](./world-cost.ts.md)) and three's count of geometries and
  textures; the browser tells no size of the memory they take. No place.

## Examples

```ts
const world = view.setWorld((parts, requestFrame) =>
  createWorldTrial({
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

- `world-trial.test.ts` (fake renderer with programs that link after some
  frames):
  - the city never alone: near the ground, with houses there, on the way to the
    whole Earth and back, after AR in and after the first load, without land,
    and what is left when the globe fails;
  - the load: asked for at once, the plain picture until the land is there,
    coarse until the city is in it, paced until the first load is over but every frame of a shown
    Earth, the longest wait from the load's end, a start without a city;
  - the three levels in order from far out with no draw waiting on a program,
    the city without a land that never comes, the first picture without the
    land or without a base picture, a step's program that does not link and one
    that is never ready, AR in the middle, the zoom limit and the houses kept at
    it;
  - a change of place: nothing of the old one, the longest wait, a place without
    heights, from far out, and with a globe that failed;
  - the controls lent and given back, the link's distance, the run and what ends
    or holds it, the release and the dropped load, a failed load, one that
    hangs, a throwing frame;
  - the forests' governor, the city's cloud shadows and the ground's colours
    told right in each stage;
  - the switch: the first shown globe frame adds no program, the fade and its
    opacities.
- `playwright-tests/scene-frame.spec.js`, "one world to the whole Earth": the
  page without a key asks for the globe and never shows the city alone, one with
  `world=off` asks for none of it; the whole way out and back in a browser.

No test data required.
