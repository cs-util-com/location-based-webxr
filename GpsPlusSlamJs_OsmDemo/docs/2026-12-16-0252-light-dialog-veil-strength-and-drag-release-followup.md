# The light dialog's veil strength and a drag that ends where it began: follow-up

**Status:** filed, not acted on. Two small gaps in how the light dialog
(`src/light-dialog.ts`) shows a light that follows the sun.

## The veil has no strength slider

Between 12 and 3 degrees of sun height the painted scheme's haze veil fades
out: its colour stays and its strength falls (`src/painted-light.ts`). The
dialog has sliders for the veil's colour only, so its lightness slider shows
the full veil's value while a weaker veil is drawn. Touching that slider makes
the veil the viewer's own, drawn at full strength: the haze jumps paler in one
step. Every other slider shows the value drawn and does not jump.

Two ways out:

- a strength slider beside the three colour sliders, shown and held like the
  others, with a key of its own in the `light=` link;
- or a touched veil colour keeps the strength the sun gives it. This needs no
  new slider, but a set veil is then not drawn as set at a low sun.

## A drag that ends where it began

**Not confirmed; it would depend on the browser.** The dialog leaves a pressed
thumb alone while the sun moves and repaints it when the press ends, on
`pointerup`. Suppose the sun steps during a drag that the hand brings back to
where it began. `pointerup` then repaints the slider with the value now drawn.
A browser that sends the slider's `change` after that, comparing with the
value at the press, would commit the repainted value as if the viewer had
chosen it. It matters for the sliders that apply on release (the haze
visibility and the sky balance).

To settle it: run such a drag under the timelapse in Chromium, Firefox and
Safari with real pointer events, and log the order of `pointerup` and `change`
and the value held after. If any of them commits it, remember whether the hand
moved the thumb, and ignore a `change` from a press that chose nothing.
