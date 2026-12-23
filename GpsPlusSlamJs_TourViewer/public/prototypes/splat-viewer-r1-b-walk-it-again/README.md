# Splat viewer, variant B: walk it again

A throwaway prototype of the page that opens a saved walk (the zip the
splat trainer page saves) and shows the place in 3D. Linked from nothing in
the app and wired to no app code.

## The idea

You walked this way once; the page lets you walk it again, at eye height, on
the same line. The place fills the screen, and the only control is the walk
itself: a thin line at the bottom edge with a dot for where you are.

## How to use it

Open `index.html` over http (the site serves it under
`/tour/prototypes/splat-viewer-r1-b-walk-it-again/`), then "Try a drawn
example", or open or drop a real `...-splat.zip`. three.js 0.185.1 and Spark
2.4.0 come from unpkg, so it needs the network.

- **Walk:** the main button walks by itself at 1.2 m/s; any touch takes over.
- **Move:** swipe up or down, scroll, spread two fingers, or hold the up and
  down arrows (W and S).
- **Look around:** drag sideways, or the left and right arrows.
- **One step aside:** drag with two fingers, or hold A or D. It springs back.
- **Rise over the walk:** hold still until a ring appears, then drag up; or
  pull the dot up off its line; or hold U. Letting go comes back down.
- **Go anywhere:** drag the dot or tap the line. Far jumps are a blink, not a
  flight.
- **Why is it blurry:** tap the stretch's name. The numbers are one tap more.
- **Back to a good view:** the main button changes with the situation ("Look
  ahead", "Go on after the gap", "Back to the start"). Escape looks ahead and comes down.

The line falls apart as the stretch does: whole is good, dashed is weak,
dotted is poor, an outline is missing. So colour never carries it alone.

## Every state by address

"Prototype", top right, has links to all of these.

- `?state=empty`, `drag` (a file over the page)
- `?state=opening`, `loading` (first stretch shown, others still coming)
- `?state=one`, `walking`, `whole`, `weak`, `poor`, `card` (about a stretch),
  `missing` (a stretch with `splat: null`), `away` (looked away), `end`
- `?state=not-a-package`, `practice`, `newer`, `damaged`, `unfinished` (no
  finished stretch): real broken files, sent through `readPackage`
- `?state=no-webgl` (the message only), `lost` (really loses the context)

Added to any of them:

- `&line=guess` saves the example and reads it back as a real file, without
  the walked line
- `&reach=wide` lets stretches overlap as trained ones do
- `&m=45` stands at that metre; `&theme=light` or `dark`; `&edges=0` turns
  the soft edges off; `&density=2` draws more splats; `&px=1` sets the
  pixel ratio

## What it assumes that a file of version 0 does not hold

A file saved from version 1 on holds the walked line, and the page uses it. The
rest of this section is about older files and files with a damaged line.

**The walked line.** The made-up package has it; a real one does not.

What a real file gets instead is a guess per stretch (`line.js`): along the
splats' long axis, over ground, through the gap where nothing stands at body
height, near the middle. The page says that it is a guess.

**It is not good enough; the file should gain the line.** Measured with
`node line-check.mjs` on the drawn courtyard, average distances:

- **Sideways it is close:** 0.2 to 0.5 m on a walk that bends up to 90
  degrees in all, 0.8 to 1.2 m at 180, 1.4 to 2.3 m at 270. Single places are
  0.7 to 4.7 m off, which can stand you in a tree or a wall.
- **Along the walk it is lost.** A trained stretch keeps splats up to 32 m
  from its photos, so nothing marks where it began. If the splats thin out
  with distance the guess is 4 to 5 m off. If they do not, it is 14 to 18 m
  off, and the stretches lie on top of each other and run backwards
  (`?line=guess&reach=wide&state=whole`).
- **These numbers flatter it:** the drawn walk keeps to the middle of a
  corridor, which is what the guess prefers. A square, a slope or a turn back
  was not tried, and neither was a real file.

**What to add:** one point per metre, `[x, y, z]`, in the frame of the
splats, for every stretch, missing ones included. That is 31 points or 93
numbers for a 30 m stretch, 255 for the 84 m walk, about 2 kB. A smoothed
line with a 6 cm hand sway stayed within 5 cm of the full one at 0.5, 1 and
2 m spacing and 7 cm at 5 m, on this gentle bend; a sharp corner wants 1 m.
Where tracking jumped, the file must also say that the line breaks. The line
says where somebody walked, as the splats already do.

The second assumption is a **reader that hands out one stretch at a time**:
`readPackage` holds the whole file in memory before the first picture.

## Is it dizzying on a phone?

Not tried on a phone or by a person; this needs a real one. What is built in:

- the horizon is always level, no bob and no roll, and hand sway is smoothed
- one movement does one thing: a swipe walks or turns, never both
- never faster than 5 m/s, and the dot dragged fast dims the view
- in a bend the self-walk slows so that the view turns at most about 20
  degrees a second; unslowed, a right-angle corner peaked at 39
- edges soften while moving. Narrowing the view is known to help in headsets;
  whether it does on a small screen is open, so it has a switch
- with reduced motion set, no gliding: a new view every 2.5 m

## What is drawn at once

- The stretch you stand in, fading over 2 m each side of a seam. If a stretch
  ends where its walk ends, as in the example, its neighbours are drawn too.
- Rising shows every loaded stretch, the most expensive moment.
- Loaded ahead, nearest first, up to 2.4 million splats, or 800,000 on a
  touch screen (picked, not measured). Farther ones are dropped and loaded
  again.
- A phone would lose first: pixel ratio (1.5 at most already), then the far
  stretches when rising. Nothing is drawn while nothing moves.

## The three greatest weaknesses

1. **It stands or falls with the walked line.** Without it, a real file can
   put you in the wrong place or walk you backwards.
2. **Rising is a hidden gesture.** Only a hint after the first steps tells of
   it, and it swings a quarter turn on a wide screen so that the walk lies
   from left to right.
3. **It is narrow on purpose.** You cannot step up to something beside the
   path, and a long walk is many swipes: about 20 for these 84 m. And as the
   file is read whole, a walk of many stretches may not fit in a phone's
   memory.
