# `worker/city-builder.ts`

## Purpose

Decides which map cell of the city is built next, builds it, and says how many
the page still has to ask for. One cell per call and each call in steps, so the
worker can answer something else in between.

## Public API

- `createCityBuilder(sources): CityBuilder`
  - `look(request)`: what a full pass can say before it builds anything: the
    cells, how many are owed, and the levelled heights when the page has
    others. The areas go to the page with it. It too forgets what failed.
  - `forUpdate(request, ahead?)`: for a full pass. Builds the cell under the user when
    it is owed, and no other. Forgets which cells and paint failed, so a refresh
    tries them again. When the page draws nothing of that cell, `ahead` gets its
    houses as soon as they stand, in a part of their own (`restIsDue`): the
    streets and all after them take as long again (houses 3.3 s after the start
    of the build instead of 9.7 s in Cologne, in a browser on a server CPU).
    - That part has another key, so the cell stays owed: a pass that is given up
      there leaves houses, and the next one builds the cell whole.
    - An older drawing is never replaced by houses alone.
    - The cells around the user come in one piece: each step draws the trees and
      markers of all parts again, and they end no sooner for it.
  - `forNextCell(request)`: builds the next owed cell, the user's first, then
    the nearest. `undefined` while a full pass runs.
  - Both are `Steps` (`osm-h3`): run them with `runSteps`, or in pieces with
    [`in-pieces.ts`](in-pieces.ts.md). **One at a time:** a caller that takes up
    another request in a rest never runs the first one on.
  - **What comes in a rest is owed:** a download, other heights or the end of the
    ring's wait adds one to `owed`, so the page asks again. A part keeps the
    placement and the ground it began on.
  - Both answer with a `CityUpdate` (`protocol.ts`): at most one part or one
    failure, the planned cells in order, how many are still owed, and the
    ground paint, the border squares and the exact water when the page has others.
- `CityRequest`: where the user is, the frame's origin, the choices, and the
  keys of what the page draws.
- `CitySources`: where the builder reads the world from (the held cells and
  their data, the height grid and its stamp, whether a pass runs). `build`,
  `paint` and `fillWater` can be replaced by a test. `timed` runs each cell build, each
  ground paint and each build of the water and keeps its time for the perf log
  ([`worker-times.ts`](worker-times.ts.md)); the plan and the border squares are
  in neither.

## Invariants & assumptions

- **The exact water is one mesh over all cells**
  ([`city-water.ts`](city-water.ts.md)), so it is built twice in a load: with the
  first reply, and when nothing is owed any more. Its key holds the painted
  window, the files, the height grid's stamp and what water changed in each cell
  (`GroundWater.stampOf`), and the pillars that the parts draw in it: the wakes lie
  behind what is drawn, so they come from the built parts and not from the map again. Only for a request with `water` and a ground; for any
  other the key is `"none"` and the page drops what it has. The paint of such a
  request has a shore (`city-options.ts`). A failed build is reported once as
  `waterFailed` and tried again by a refresh.
- **A cell is owed when the key of its drawn part is not the planned one.** So
  a reply lost on the way, a changed file, better heights, another scheme or
  another softening strength need no bookkeeping.
- **Other heights anywhere make every cell owed:** one stamp stands for the
  whole grid. Better heights, which come late, do that once a place.
- **A walk or a tap inside the user's map cell builds nothing.** The box, the
  heights and the choice of visited cells all go by the cell
  ([`build-window.ts`](build-window.ts.md)). Crossing into another cell moves all
  three, and every cell is owed then.
- **Another zero of the heights builds nothing:** `placement.referenceHeightM`
  names the one a part was built above, and the page moves the part.
- **Bridges last.** A drawn cell that lacks nothing but what other cells know of its
  bridges is not owed while a cell is missing or a neighbour is due (`complete`). Each
  arrival can tell more of them, and a correction costs as much as a cell.
  - Until then a deck or an area at a cell's edge can lie wrong: by 1.9 m at most in an
    old town by a river. Steep ground at a bridge's end can make it more.
  - It is told by the key: the bridges come last in it, so a drawn key that begins like
    the planned one differs in them alone. Any other difference builds the cell at once,
    with all that is known of its bridges by then.
  - A neighbour that fails ends the wait like one that arrives. One that never answers
    fails by the tile source's own limits, about 5 minutes for one cell and 26 for all six
    in a row. Only a file of our own host that keeps coming in drops has no limit.
  - A failed neighbour that a later try brings is built, and the bridges that
    it changes are corrected once more.
- **A part's key** is made of the cell and its file's version, each earlier cell
  and version, the stamp of its own water, the build window, the box areas are cut to, the frame's origin, the stamp of the height
  grid and the choices, and at its end the ways other cells hold of its bridges with their
  course and the tags that decide a deck. A version is the file's source and download time.
- **An item is drawn by the first cell in the order whose data holds it**
  (`cell-order.ts`); a later cell skips it by its key. Nothing is stored as
  taken: the order and the data alone decide, so any order of arrivals that
  leads to the same order of cells gives the same parts.
- **A marker at the edge of a cell stands as the cell says that reaches furthest beyond
  it** ([`edge-markers.ts`](edge-markers.ts.md)), whichever cell draws it: that one gives
  it in `settledPoi`, and no earlier part is built again.
- **Every cell is built from its whole data**, also what it skips, so a
  building's neighbours and a marker's host are known.
- **What two cells cannot agree on.** A building whose outline is in one file
  and whose parts are in the other is drawn by both, and an invented height or
  roof can differ where a neighbouring house lies outside the cell's box. This
  happens only at a box's edge or where two files differ in age.
- **The window does not depend on what has arrived.** It spans the seven cells
  around the user and the kept visited ones, cut to the drawn ground
  (`CitySources.groundReachM`, [`build-window.ts`](build-window.ts.md)).
- **The order starts anew when the page draws nothing**: at boot and after a
  jump to another place.
- **A cell that cannot be built is left out.** It is remembered with its own
  inputs, without the earlier cells, so a neighbour's arrival does not try it
  again. The cells behind it are planned without it and draw the ground it
  shared with them. Every reply lists the excluded cells still in view in
  `failedCells` so the page can retain their old parts even after a lost reply.
- **The water of the held cells is levelled before any key is made**
  ([`ground-level.ts`](ground-level.ts.md)). A part's key holds the stamp of the
  water in its own cell, not of the whole grid, so a river that comes with
  another cell builds nothing again here. The reply carries the heights
  (`CityUpdate.heights`) when the page names others.
- **The ground paint is one picture.** Over the seven cells where the ground
  reaches past them, so it stays while the user walks about the cell and the
  visited cells do not make its texels coarser; their ground beyond it keeps
  the plain colour. On the near ground alone it covers every held cell, cut to
  that ground. It reads all held cells that reach into it, also one whose
  buildings failed. It is made again only when the held data,
  the window, the frame or the scheme change, not for other heights. A paint
  that failed is named once and tried again by a refresh. Where the page draws
  no ground its key is `"none"`.
- **A pedestrian square that reaches over the edge of its cell's box is built
  apart** ([`open-squares.ts`](open-squares.ts.md)). It has to lie under the
  roads that cross it, and a road beyond the box may be in a neighbour's data
  only: built from its own cell alone it can bury that road. All such squares
  are one more part, `CityUpdate.squares`, built from the roads of every planned
  cell. The cell that comes first still decides that a square is drawn, and as
  which version, and it keeps everything of it but the surface.
  - They are built when the page has none, and else with the last owed cell. So
    while cells are owed after a move or an arrival, a path that is new over a
    square can be buried, and a square that another cell takes over can be
    missing or be drawn twice in the same place.
  - Their key holds every planned cell's version, so any arrival builds them
    again. Without any, or with the markings off, the key is `"none"`.
  - A failure is named once and tried again by a refresh, like the paint's.
- **The details near the camera are built twice in a load:** for the user's cell alone, and
  over all cells once every one is there (`complete`: each neighbour held or given up,
  none owed).
  - The neighbours are downloaded one after the other, which can take minutes. Waiting for
    them left a cemetery without its stones for that long.
  - The early ones come with the first reply after the user's cell is on screen: built with
    that cell they kept the city back by 0.5 s.
  - An arrival does not build them again: over all held cells that would cost 0.3 to 1.0 s
    each time. Other heights or water in the user's cell do, or they would float.
  - Those of all cells stay until the next ones of all cells. After a move or a change of
    colours the old ones stay until then.
  - What lies beyond the box of the user's cell comes at the end only.
- **The exact water** is built with the first cell as well, or the river would be pixels
  for the whole load.
- **What other cells know of a bridge is kept** until a cell or a version
  changes, for every request makes a plan. Kept, a plan takes under 1 ms. An
  arrival finds it anew once: 0.13 to 0.5 s for the seven cells of a dense city,
  0.7 to 0.9 s for thirteen dense cells.
- **A bridge between two cells is settled from both.** A cell gets the bridge
  ways the planned cells know of its bridges (`bridgeWaysBeyond`), also those that run beside them, so the deck
  is level while the far bank is missing and is built again once it is known. A
  cell without a bridge gets those that raise one of its ways. So
  are the streets of other cells under its bridges and under those it gets
  (`streetsBeyond`), since they lift a bridge.
- The planned cells' features are kept by key until the cell leaves the plan or
  its file changes.

## Examples

```ts
const builder = createCityBuilder(sources);
// Both give steps; `runSteps` runs them to the end, `inPieces` with rests.
const first = runSteps(builder.forUpdate(request)); // the user's cell
const next = runSteps(builder.forNextCell({ ...request, drawn })); // a neighbour
```

## Tests

- `city-builder.test.ts`: when the details come (the user's cell, all cells), the order of the builds (user, nearest, a late
  neighbour, a walk into a held neighbour, a move, a jump, the visited cells);
  when a cell is built again and when not; a look builds nothing and levels the
  water first; a neighbour and other heights that come in a rest; nothing for a walk inside the
  user's cell, and the window of another cell; cells and paint that
  fail, and that a failed cell's old part does not speak for the whole city
  after a scheme switch; what a cell leaves to an earlier one, also with files of different age
  and with a building whose parts are spread over two files; the squares over
  an edge: their height against one build of everything, what they are built
  from, when, and what happens when they fail; and which steps are timed.
  And the bridges: missing cells first, one correction when no neighbour is due, other
  changes not held back, a walk into the next cell during the load.
- `bridges-last.test.ts`: the correction comes also when a neighbour is refused, never
  answers, or comes at a later try. Real tile source, ring, queue and page loop; only
  the network and the clock are played.
- `city-builder.property.test.ts`: after any sequence of arrivals, refusals,
  walks, jumps, newer files, heights and schemes, the page holds what its cells
  give when they are built directly in one go; and where the files agree, each
  thing of one build over everything exactly once; and the parts are the same whether
  the bridges are corrected last or at once.
- Both run on [`city-world-fixture.ts`](city-world-fixture.ts.md).
- `city-extracts.test.ts`: two real quarters cut into small cells, against one
  build of the whole: nothing missing or twice, and the number of buildings,
  barriers and markers that look different at a cut edge, pinned per kind.
  The same quarters through this builder: every corner of the roads, areas and
  squares within 0.1 m of where one build puts it.
