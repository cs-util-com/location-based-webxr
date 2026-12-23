# ar-height-handle.ts

## Purpose

Draws the height handle (a vertical double arrow that always faces the viewer) and a thin line from the ground up to an item in the air. Where it stands is `ar-parts.ts`'s.

## Public API

- `drawHandlePicture()`: the arrow on a canvas. Throws where the browser has no 2D canvas.
- `createHeightHandle(parent, picture)` -> `update(frame | null)`, `parts` (`arrow`, `line`), `dispose()`.

## Invariants and assumptions

- Drawn over everything, at a fixed size on the screen, 1.15 times larger while held.
- The line is a rod 3 CSS pixels wide: a GL line is one device pixel, hardly visible on a phone.
- No line below 2 cm.

## Tests

`ar-height-handle.test.ts`, with a plain texture: size, place, line, hiding, leaving the scene. The picture is looked at in the browser test's screenshots.
