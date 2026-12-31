# `styles/measuring.css`

## Purpose

The look of the measuring mode (`src/measuring/measuring-hud.ts`) and of the button that opens it. Linked from `index.html` after `app.css`.

## Scope

- Every selector starts with `#btn-measure`, `#measuring`, `#measuring-picture` or `#app[data-measuring]`. Colours are variables on the first two, not on `:root`.
- Where the Measure button stands is in `app.css` with the rest of the recording row: in line beside Mark Point, or on the line above it where a narrow screen has no room for both.

## Contracts

- **`#app[data-measuring]` hides `#controls` by `visibility` only.** The buttons cannot be pressed and come back in the state they were in. The status keeps two lines and loses its rows.
- **Layers:** the picture (`#measuring-picture`, 5) lies over the canvas and under the status (10) and the mode's controls (`#measuring`, 11). `#measuring` itself takes no touch; its buttons and its card do. So a press on a button is never a tap on the picture as well.
- **The middle of `.ms-sight` is the exact middle of the screen,** where the measured ray goes through.
- **The shutter is in the left corner in every format,** with its pill to the right of it. In landscape up to 560 px of height the pill stands on it instead. "Exit measuring", on two lines with the recording dot above it, is in the right corner: beside the pill a phone narrower than 360 px has no room for more. Below 400 px both take less room: they stay apart from 344 px on, and at 320 px their outlines touch. Both are hidden with the other controls while a card is open, because the card takes that place on a phone.
- The open HUD menu lies over the mode's controls (12), because the pill reaches up to it in a low landscape.
- With reduced motion nothing animates.
