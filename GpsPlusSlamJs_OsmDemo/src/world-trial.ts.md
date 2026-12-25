# `world-trial.ts`

## Purpose

One world from the street to the whole Earth, around the city: when
the globe ([`world-globe.ts`](./world-globe.ts.md)) is loaded, drawn and put
to rest, how far the controls reach meanwhile, and the hands-off run out and
back (`zoomrun=<seconds>`). With `on`,
the page's default, the city is never drawn alone unless the globe fails.

## Public API

- `createWorldTrial(options): WorldTrial`: `mode`, `runSeconds`, the view's
  `parts`, `requestFrame`, the globe's options, the link's camera distance
  (`standAtM`) and `loadGlobe`, which fetches the globe's code.
- `WorldDrawer`: what `BuildingView` calls: `driveCamera(atMs)` before the
  controls' update, `draw(atMs)` (false: the view draws its own frame),
  `wantsFrame()`, `tookCamera()`, `drawsAlone()` (the next frame has none of the
  city in it, so the city's own shaders are not waited for), `globeTookPart()`
  (the globe was drawn, loaded under the city or failed in the last frame, so
  its time says nothing about the city's forests), `showsCity()` (the last one
  had the city), `perfSection(firstBuildingAtMs)`, `release()`, and
  `afterFrame(atMs)` once the frame is drawn, whoever drew it (the fade below).
- `WorldTrial` adds `start()` (the first load is done), `bootEnded()` (the
  page's first refresh has ended, with a city or without one), `whenDrawn(run)`
  (once the globe is drawn with the city in it, or has failed; the orbit waits
  for it with `world=on` and with a far link, whose address is written then) and
  `linkDistanceM()` (the link's distance while the camera is still to go there,
  which the page keeps in the address; undefined after a failure).
- `placeChanged()`, on `WorldDrawer`: the scene stands at another place now.
- `WORLD_TRIAL`: the waiting distance, the load's shortest and longest time,
  how long the first picture and the city wait for the land, the time between
  two frames beside the first load, the run's turning point and hold.

## Invariants & assumptions

- **Nothing of the globe is asked for before it is wanted**: with `zoom` and no
  run not before the camera is 2 km from its target.
- **With `on` the city is never drawn alone**: not while the globe loads, not
  with houses on screen, the data saver on or after AR. The stage is `loading`
  from the start, every frame before the globe's first is the plain picture
  (`drawsAlone()` is true, so the city's own shaders are not waited for), and
  the globe is asked for at once at every distance. Once the first load is over
  (after AR) it comes back whole, with the city in it. The city alone shows
  only when the globe has failed, and the label says so.
- **Near the ground with `zoom` the city comes first.** A page that opens at
  1500 m or nearer (`cityComesFirst`) draws the city's own frames, as with
  `world=off`,
  and asks for nothing of the globe, not even its code, until its first houses
  are drawn: the globe's programs would stand in the driver's queue before the
  city's. The houses' own frame asks for the globe, which then comes whole under
  them, coarse and paced. Three things end the wait sooner: the camera
  goes beyond 1500 m (then the Earth comes first, as below), a start that brings
  no city, and AR, after which nobody waits for the globe.
- **After a change of place nothing of the old one is drawn.** The held ground
  and houses are the old place's until the worker answers, and stood at the new
  one for seconds. So the globe starts over there as at the page's start, with
  the plain picture and the label: the new land, then the city once another
  ground is held (20 s at most, and at once when a place has no heights). From
  beyond 4 km the globe stays on screen in its own picture.
- **The Earth comes before the city** with `on`, and with `zoom` from farther
  out where the link is sure to
  show the globe (`globeIsSure`: `on`, a `zoomrun`, or a link's camera beyond
  the 2 km of the switch): the city's data takes longest of all to come, and
  from there the Earth is the view. It is built up in three levels:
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
    city to be shown, and begin again when it comes back. Houses that were on
    screen first wait there for their heights as long.

  Each step is compiled ahead under the frames that show the level before it
  (two frames at least, for both of the near scene's orders) and fades in. With
  the city's houses on screen before the globe is ready, nothing is built up:
  the globe comes whole, as on an ordinary way out. Near the ground with `zoom`
  that load is then silent: the stage stays `city`, with no label. A step whose
  programs never report ready comes after 20 s (`maxLoadMs`), as the first
  picture does; the driver then finishes them in that frame.

- **Until the Earth's first picture the page shows a plain one**
  ([`world-start.ts`](./world-start.ts.md)): sky and a round Earth in the land's
  colour, from the link's distance, under the label. It needs no download and is
  the one small program the page waits for. The city's own frame is not drawn.
- **What goes first on the line, and why.** Where the Earth comes first, the
  globe's code is fetched beside the worker's start (`main.ts`), its few coarse
  pictures and the coarse land (`setCoarse`) as soon as it is made: together
  they are small, and they are the first thing to look at. The city's own data
  is asked for by the worker at the same moment as without the globe and waits
  for none of it. Fine land and full detail wait for `start()`, when the city's
  load is over, as they are large and would share the line with the city's data
  tile. For the processor the globe draws at full speed only until its first
  picture and during a step or a run; otherwise a frame each `besideLoadFrameMs`
  until `start()`. Under a city on screen that pace also holds while the user
  moves the camera. The shown Earth is drawn in every frame a moved camera asks
  for: it is the whole picture, and would move in steps under the hand.
- **The longest wait** of a load beside the first one counts from `start()`,
  and so does the time limit of the globe's code, as they share the line. Two
  cases do not wait for `start()`, as the page would else show no Earth for the
  whole first load: level 0 counts from its beginning (a base picture may have
  failed for good), and level 1 from the moment its land is in (a program may
  never report ready). With the camera at rest the first picture therefore
  comes within about 26 s after the globe was made.
- **With the browser's data saver on `zoom` asks for nothing early** but waits for
  the way out. `on` asks at once all the same: it shows no city alone, so
  waiting would leave the page with that plain picture and save nothing.
- **After AR with `zoom` nobody waits for the globe any more.** Asked for again while the
  first load still runs, it comes after the first houses, coarse, paced and
  without a longest wait until that load is over.
- **A start that brings no city ends the waits too.** No `start()` follows it,
  so `bootEnded()` without houses is the end of the first load: full detail,
  full speed, the longest wait counted, and the city's own ground in the
  picture, as a city may still come. A queued run does not wait for that: it
  begins with the globe. Only with data saver on, where the globe is not asked
  for early, it stays `waiting`, as the orbit does.
- **The stages** (`data-world` on the scene pane): `city`, `loading`, `globe`,
  `failed`. While loading, the globe is drawn under the city's own frame, so its
  tiles are asked for; it is shown once the terrain under the city is there, or
  after 20 s without it. With `zoom` it is shown from 1500 m on until it was
  shown once, when it was loaded early, as nobody zoomed out for it. The page
  shows "Loading the globe" and the controls stop at 6 km.
- **No frame waits on a shader.** The globe's first frame after its load is left
  out (its creation was that frame's work). The next ones are compile-only
  ([`world-compile-ahead.ts`](./world-compile-ahead.ts.md)): the globe's whole
  frame, the fade's picture included, builds its programs without a draw, until
  what the level shows has come (`loaded()`: the land's tiles bring programs of
  their own, seconds after the sky's) and the driver has linked them all
  (parallel compile where the browser has it), or the load's longest time is up.
  Then the globe's one-shot tables are drawn again (`redrawTables`), and the
  hidden frames and `ready()` decide as before. A program that does not link is
  a failure of the globe, so the city stays as it was. The perf log notes how
  many programs were compiled ahead and how many the first shown globe frame
  added (0).
- **The switch fades** ([`world-fade.ts`](./world-fade.ts.md)): in the frames
  before it, the old view's picture is kept (the city's while the globe loads
  hidden, the globe's under 4 km, the hand-over's top); the first frame of the
  new view gets it drawn over whole, thinning out over 0.25 s while the camera
  goes on moving. Both ways. `wantsFrame()` holds while it fades; a failure and
  `release()` free the picture.
- Back under 1500 m (`zoom`) the city draws alone; the globe stays in memory,
  gets no updates and returns without a load. Where the page never drew the
  city by itself (the Earth came first), its own frame's shaders were never
  asked for: the globe then draws one frame more, with `drawsAlone()` false, so
  that the view waits for them under that picture, those of the ambient
  occlusion's passes included. A camera that turns back out during
  that wait makes `drawsAlone()` true at once, so the globe goes on instead of
  a standing picture. The city's first own frame still
  takes about half a second on a laptop: the driver finishes a program at its
  first draw.
- **The 6 km limit has a metre of play**: a camera held at the limit measures a
  hair more than 6 km, and must not lose the houses on screen for it.
- **The link's distance** is applied once more by the globe, since the controls
  hold the camera at 6 km until then: where the globe comes first, before its
  first frame, so that it loads what is looked at (the controls then reach that
  far too); else after its first frame. Not if the user moved the camera, a run
  drives it, or the view was released before. The callbacks of `whenDrawn` are
  called once the camera stands there and the city is in the picture, so an
  `orbit` circles at that distance.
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
  passes leaves a texture there.
- Beyond 4 km a drag turns the view in place of moving the map, the zoom is
  twice as fast, and the camera stays above the horizon. All of the controls'
  own values come back.
- **The run** begins as soon as an early globe is loaded, else after `start()`;
  it waits at 2.5 km until the globe draws, goes to the whole Earth and back to
  the distance it began at. A gesture ends it (`data-zoomrun`: `waiting`,
  `running`, `done`, `stopped`). Time spent in the hold does not count, so the
  way out is as long as the link says.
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

- `world-trial.test.ts`: `on` never shows the city alone: near the ground, with
  houses there, with the data saver, at the city's zoom limit, on the way to the
  whole Earth and back, after AR in and after the first load, without land, and
  what is left when the globe fails; no request with `zoom` before the camera is
  out; a link that will
  need the globe: at once, the run with it, coarse and paced until the load is
  over, also under a moving camera, but every frame of a shown Earth; silent
  under a city near the ground, the longest wait from the load's end, nothing
  early with data saver on, nothing again after AR; AR in and out before the
  first load's end; a start without a city, far out and near the ground; a page
  that opens near the ground: the city's own frames and nothing of the globe
  before the first houses, the globe whole under them, the Earth first from 1501
  m on, the camera that goes out before the houses, no city at all, and AR; the
  Earth before the city: a plain sky and land from the first frame until the
  globe, the
  three levels in order from far out with no draw waiting on a program, the city
  without a land that never comes, the first picture without the land or without
  a base picture, a step's program that does not link and one that is never
  ready, the city's wait for the land counted only where the city can be shown,
  AR in the middle, the zoom-out's limit and the houses kept at it; the page's
  wait for the shaders of a city it never drew, and a camera that turns back out
  meanwhile; the perf section's times and counts; the city drawn until the
  terrain is there, and the longest wait; the controls lent and given back; the
  way back with the globe kept; the release, the dropped load and the run it
  ends; a failed load, one that hangs, a throwing frame and the way back over
  the city; the run's hold, its turning point and its end at the view it began
  with, with slow frames too, and a gesture that ends it; the link's distance
  after the first frame, and not after a gesture; the globe's part in a frame,
  for the forests' governor; the city's cloud shadows, whole until the globe
  draws, after its release and after its failure; the ground's colours on the
  way and their return; the land that comes after the globe's own programs,
  built ahead too, and the longest wait without it; the switch: no draw waits on
  an unbuilt program and the first shown globe frame adds none, the fade both
  ways (its opacities), a program that does not link leaves the city unchanged,
  AR's release and the globe's return, and a load on the way out with data saver
  on (fake renderer with programs that link after some frames).
- `playwright-tests/scene-frame.spec.js`, "one world to the whole Earth": no
  globe request with `world=off`, nor with `world=zoom` before the zoom-out; the
  page without a key opens in the globe and never shows the city alone; the
  whole way out and back in a browser.

No test data required.
