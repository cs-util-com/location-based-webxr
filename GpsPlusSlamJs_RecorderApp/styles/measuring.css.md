# `styles/measuring.css`

## Purpose

The look of the measuring mode (`src/measuring/measuring-hud.ts`) and of the button that opens it. Linked from `index.html` after `app.css`.

## Scope

- Every selector starts with `#btn-measure`, `#measuring`, `#measuring-picture` or `#app[data-measuring]`. Colours are variables on the first two, not on `:root`.
- Where the Measure button stands is in `app.css` with the rest of the recording row: above the row in the middle in portrait, above the map pill in landscape, which is about where the shutter of the open mode is.

## Contracts

- **`#app[data-measuring]` hides `#controls` by `visibility` only.** The buttons cannot be pressed and come back in the state they were in. The status keeps two lines and loses its rows.
- **Layers:** the picture (`#measuring-picture`, 5) lies over the canvas and under the status (10) and the mode's controls (`#measuring`, 11). `#measuring` itself takes no touch; its buttons and its card do. So a press on a button is never a tap on the picture as well.
- **The middle of `.ms-sight` is the exact middle of the screen,** where the measured ray goes through.
- Landscape up to 560 px of height puts the shutter under the right thumb, with Done beside it at the top.
- With reduced motion nothing animates.
