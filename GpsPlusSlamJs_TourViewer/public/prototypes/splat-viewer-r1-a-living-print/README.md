# Splat viewer, round 1, variant A - the living print

A throwaway prototype of the page on which somebody looks at a walk they
recorded and had turned into a 3D picture. It is wired to no app code and
linked from nothing in the app.

## The idea

A stretch of the walk is a photographic print that fills the screen and turns
out to be a window: the place lies a little deeper than the paper and moves
with the mouse or the tilt of a phone. The other stretches lie at the edge
like a contact sheet, each with its verdict written on it by hand.

## How to use it

Serve `public/` with any static server and open this folder's `index.html`.
Choose "Look at a drawn example", or open or drop a zip saved by the splat
trainer page.

- **Look around:** drag. The view turns about a point three metres ahead.
- **Walk:** double tap a spot to stand in front of it; pinch, turn the wheel
  or press the up and down arrows to go forward and back. Two fingers, or
  Shift and a drag, also go sideways.
- **At the border** the picture fades into bare paper, the walked line shows on
  the ground, and the view springs back when let go. At the end of a stretch
  the next small print lifts and calls.
- **Back to the first view** appears once the view has moved (key: Home).
- **Another stretch:** tap its small print (keys: Page Up, Page Down). "All of
  it" shows the whole walk from above; a tap there opens a stretch.
- **The numbers** are on the back: tap the handwriting to turn the print over.

## All states

The small "Prototype" tab at the top opens the panel with every state and
switch. By address, `?state=` takes:

- `start`, `drop` (a file held over the page), `reading`
- `loading` (the first stretch shown, the others still coming)
- `stretch`, `walk`, `weak`, `poor`, `missing` (the second stretch is not in
  the file)
- `not-a-package`, `practice`, `newer`, `damaged`, `empty` (each is a real file
  that the real reader refuses)
- `no-webgl` (still pictures only), `lost` (the graphics went away)
- `trainer` (a drawn stand-in of the trainer page; a tapped print grows out of
  its row and shrinks back into it)

Further switches: `hold=soft|firm`, `path=off` (as a real file: the walked line
is guessed), `density=1|2|3`, `theme=light|dark`, `sway=off` (no greeting
movement), `pixels=0.5` (draw fewer pixels, for a slow test browser).

## The two strengths of the hold

- **Softly:** 2.2 m to each side, 100 degrees of turning to each side.
- **Firmly:** 0.6 m and 40 degrees.

Both numbers are chosen by eye on the drawn example. A real walk with photos in
one direction only may need less turning than "softly" allows.

## What it assumes that a file of version 0 does not hold

A file saved from version 1 on holds the walked line, and the page uses it. The
rest of this section is about older files and files with a damaged line.

- **The walked line.** With the drawn example it is known. For a real file it is
  guessed from the splats: the middle of the ground each stretch covers, 1.5 m
  above it. On the drawn example the guess lies at most 1.5 m beside the real line
  (densities 0.1, 0.5 and 1, two seeds). A place open to one side pulls it off
  the path. The page says that the line is a guess when it shows the whole walk.
- **The start.** A lone stretch is assumed to start at the end nearer to the
  recording's origin.
- **First views and small pictures.** They are computed here. A saved view and a
  saved picture per stretch would show a print before its data is read.
- **Reading one stretch at a time.** `readPackage` reads the whole file before it
  returns, so with a real file the first print waits for all of them, with a
  progress bar. Only the drawn example can show the first one early.

## What is drawn at once

- One stretch (up to 400,000 splats), or for the whole walk at most 160,000,
  thinned and cut to 9.5 m beside the line. Never more than 1.6 million pixels,
  and nothing while nothing moves.
- A phone would drop pixels first, then thin the stretch the same way, then
  leave out the whole walk in 3D and keep its still.
- All stretches stay in memory as read. A long walk on a phone would need them
  read from the file one at a time.

## Its three greatest weaknesses

1. **The walk is cut into rooms.** Going on means laying another print on top,
   and near the end of a stretch the place simply stops. How the stretches
   connect is seen only from above.
2. **It hides its reach.** Nothing but the greeting movement says that the print
   can be entered; double tap and pinch are found by trying. iPhones get no
   tilt, since it needs a permission question that is not asked here.
3. **The view from above shows what was never photographed.** It is clean in the
   drawn example. A real splat may look ragged from there, and the guessed line
   may lie beside the path.

## Files

- `app.js` the page and the hands on it, `words.js` its words, `panel.js` the
  prototype's own panel, `live.js` the live picture (three.js and Spark).
- `worker.js` reads the file and draws the stills with `paint.js`, so the
  first, empty frames of the live picture are never seen.
- `hold.js` and `ply.js` the pure maths and the file format, tested in
  `hold.test.js`.
- `../splat-viewer-shared/splat-demo-package.mjs` the drawn example and the reader.

The handwriting (Caveat, OFL), three.js and Spark come from unpkg.com at fixed
versions; without the font a system hand stands in.
