# Splat viewer, round 1, variant C: the model on a table

A walk that was turned into a 3D picture stands as a small model on a dark
table, and the person bends over it. A tap on a place glides down to eye
height there; one action lifts them back up over the table.

A throwaway prototype: linked from nothing in the app and wired to nothing.
It draws real splats with three.js 0.185.1 and Spark 2.4.0 from unpkg. The
place is drawn in code (`../splat-viewer-shared/splat-demo-package.mjs`), no real one.

## How to use it

- **Open:** drop a saved zip on the page or choose it, or "look at an example
  first". The first stretch can be looked at while the others still load.
- **Over the table:** drag to turn and tilt, pinch or wheel to come closer,
  two fingers to slide along the walk. Tap a place to stand in it. The label
  at a seam says how a stretch turned out and, when tapped, why. "Whole walk"
  appears once one is closer.
- **Standing in it:** drag to look around, tap the path to walk on (or wheel
  forwards). "Back to the table", Escape, bringing two fingers together or
  the wheel backwards lifts one up. Zooming out means "away" in both places.
- **Keys:** arrows turn or walk, plus and minus zoom, Enter stands at the
  figure, Escape goes back one step, Tab reaches the labels.
- The orange figure is 1.75 m tall: it gives the scale and marks where one
  stands or stood last. With a mouse it hops to where a click would lead.

## Every state

The "Prototype" button at the top right lists them; the address takes the
same names as `?state=`:

- `empty`, `drag` - nothing opened; a file dragged over the page.
- `reading` - a file being read; `loading` - the first stretch is there, the
  second at 60 %, the third an outline of its length.
- `walk` - the whole walk; `stretch` - one stretch alone (`&stretch=1|2|3`).
- `weak`, `poor` - a label opened; `missing` - a stretch with `splat: null`.
- `inside` - standing in it (`&m=40` for metre 40).
- `not-a-package`, `practice`, `newer`, `damaged`, `empty-file` - each refusal
  of `readPackage`, from a file that really has that fault.
- `no-webgl`, `lost` - no WebGL 2; the graphics context really lost.

More: `height=`, `border=`, `keep=` (share of splats drawn, 0 to 1),
`honest=0`, `nopath=1` (treat the example as a real file), `density=`,
`budget=` (most splats at once), `pixels=`, `theme=light|dark`, `still=1` (no
motion, for pictures).

## The two cuts, and the values to build in

Seen from above, what floats in the air lies between the eye and the ground.
So nothing is drawn above a height, or beyond a border beside the walk, both
with a soft edge of 0.5 m. Gliding down brings all of it back.

- **Height 2.4 m.** Tried at 1.2, 2.4, 3.5 and 8 m. At 1.2 m it is a floor
  plan. From 3.5 m the half-eaten tree crowns show. 2.4 m keeps walls, doors
  and trunks. A place of low hedges would want less, a hall more.
- **Border 8 m, 10 m where the line is a guess.** Tried at 5, 8 and 14 m. At
  5 m the walls are gone and the place with them; at 14 m half the slab is
  bare. This hangs on how wide the place is: the example's walls stand at
  7 m. An open field or a narrow lane would each want another value, so a
  build should take it from the file's own splats.
- With the walked line known, whatever floats within 0.45 m of it between
  knee and head height is dropped as well: the camera went through there, so
  it must be air.

## Is a splat trained from eye height good enough from above?

- **For the ground and the walls up to head height, yes. For everything
  higher, no,** and the cut is what makes the view possible.
- "Hide what a walker never saw" (on at the start) works that out from the
  example: every 2 m along the line it looks around within 75 degrees of the
  walking direction and up to 25 m, and drops each splat hidden behind a
  nearer one. That removes 22 % of the good stretch and 36 % of its splats
  above 2.5 m; crowns become bowls open at the top and the far side, and the
  first metres beside the start are bare. Somebody who only points the phone
  ahead (40 degrees) loses 38 % and 49 %; somebody who looks all round loses
  6 % and 13 %. So how the walk was filmed matters more than the viewer.
- **Still kinder than the truth:** a real trainer does not leave a gap where
  nothing was seen, it leaves stretched smears and haze. No real package was
  available here, so that is untried and could reverse the verdict.
- What is missing shows as the bare card of the slab, never as a black hole.

## What it costs on a phone

- From above, every stretch is held and drawn at once. The cut and the hiding
  drop splats before sorting: of the example's 178 849 splats 84 881 are
  drawn (47 %). At 8 m height and 14 m border it is 152 849 without the
  hiding.
- Spark works through all held splats again in every frame in which the view
  moves, also those not drawn. So the slow turn is the dearest moment; once
  touched, the page draws only when something changes.
- Real stretches hold up to 400 000 splats, so three are 1.2 million. On a
  touch device the page draws a random share, at most 600 000 before the cut,
  each a little larger; at 35 % the model still reads well. Standing inside,
  all are drawn, but no stretch more than 45 m away.
- On a phone it would first drop the slow turn, then the mist's five layers,
  then the share, then pixels (already at most 1.5 per CSS pixel).
- `readPackage` reads the whole file before the first stretch shows. A walk
  of ten stretches of 100 MB will not fit in a phone's memory. Built for
  real, it must read one stretch at a time and drop far ones when inside.
- Only software rendering was at hand: no frame rate was measured.

## What it assumes that a file of version 0 does not hold

A file saved from version 1 on holds the walked line, and the page uses it. The
rest of this section is about older files and files with a damaged line.

- **The walked line.** The seams, the border, the slab's shape and where one
  may stand all need it. Without it the page guesses a line through the
  middle of each stretch's small splats. On the example the guess is off by
  up to 2.2 m sideways for the full walk, and 3.1 m for one stretch alone.
  The example is the easy case; a walk round a corner within one stretch
  will be cut straight. One position per metre in the manifest would end it.
- **The ground's height,** taken as 1.5 m below the line, or guessed from the
  lowest height at which many splats lie.
- **Which stretch owns a spot.** Stretches overlap; here each is cut at its
  own metres, by nearest point of the line.

## Three greatest weaknesses

1. **It shows a splat from where it is weakest.** Everything good about it is
   at eye height, and the first view is not from there.
2. **Without the walked line it stands on a guess,** and a guess can put the
   person inside a hedge.
3. **A long or winding walk gets tiny.** 84 m on an upright phone makes a
   person 7 to 8 pixels tall, and a tap cannot be exact. A walk round a
   block would lay its slab over itself.

Smaller: "tap a place to stand in it" is a sentence, not something one sees;
the mist hides part of a weak stretch, which may look like the fault itself.
