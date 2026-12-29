# `pier-decks.ts`

## Purpose

Wooden decks for jetties and piers, also for those mapped only as a line.

## Public API

- `addPierDecks(out, features, { frame, groundHeightM?, box }) -> number`: adds them
  to a `NearDetailBuilder`, answers how many.

## Invariants & assumptions

- A deck is level, 45 cm over the lowest ground at the pier (30 cm where it floats),
  and rises where the bank would come through it.
- A line is as wide as `width`, else 2 m, also where the
  tag says more than 100 m (`mapped-width.ts`). An area is cut into boards across its long
  side; one with a mean width over 8 m is a quay and keeps its paint.
- `surface` metal, concrete and the like make it grey. Boards differ a little by the
  pier's own key.
- A pier with a `building` tag is drawn as that building.
- Decks are seen up to 200 m: a marina in view stays near 10,000 triangles.

## Tests

`pier-decks.test.ts`: a line and its width, an area covered exactly, water and bank,
what gets none, an impossible width, the boards' tones.
