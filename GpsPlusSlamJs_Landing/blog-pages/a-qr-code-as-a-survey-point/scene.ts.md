# `scene.ts`

**Purpose:** runs the one scene of the page: which part of the text is being
read, what the handle does, and when a new picture is drawn.

## Public API

- `startScene()`: starts it. Throws when the page has no `#stage`, `#scene`,
  `#grip` or `#say`, or when the browser gives no 2D canvas.

## Invariants & assumptions

- **The wiki decides, the page follows.** Any element with `data-scene` turns its
  section into a step. A heading can be reworded or a section can go; a text
  without markers keeps the first scene. An unknown name is ignored.
- **It comes to rest.** A demonstration ends after two to three rounds, rings
  and faint blocks stop a few seconds after the last touch, and then no picture
  is drawn until something happens. With reduced motion nothing plays by itself
  and every change is a jump.
- While the handle is held, the scene does not change; the text is read again
  as soon as it is let go.
- Only the handle blocks scrolling. A pull and its click do one thing together:
  the click after a pointer is swallowed, one from the keyboard or a screen
  reader is not.
- The stage carries `data-now` (the scene) and `sure` (the phone knows its
  place) for `style.css`.

## Example

`startScene();` once, after the page has been parsed.

## Tests

None of its own, it is wiring. The rules it uses are tested with `choose.ts`,
`gestures.ts`, `motion.ts` and `blocks.ts`.
