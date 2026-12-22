# ar-gestures.html

## Purpose

A page to judge on a phone how it feels to move, turn, size and lift an item in AR with the fingers, and to compare variants by link. A build entry linked from nothing (`/tour/ar-gestures` on the site).

## What it does

- "Start AR", then the floor: a statue 2.5 m, a picture 6 m and a pin 10 m ahead.
- Tap an item to select it, "Done" or a tap beside it to let go.
- One finger moves it, from anywhere on the screen. Two fingers turn it, size it, or lift it when both slide the same way.
- The ring's knob turns it, its white dots size it, the double arrow lifts it.
- While a value changes, that value stands over the item.
- Nothing is saved.

## The address

`src/checks/ar-gestures/gesture-variant.ts.md` lists it, `?view=desk` (the same scene without AR) included. The start page names a value it does not know.

## Code

- `src/checks/ar-gestures/`: `ar-gestures.ts` (the page), `gesture-stage.ts` (scene and controls), `gesture-items.ts` (state), `gesture-bodies.ts` (the items), `gesture-variant.ts` (the address).
- `src/ar-edit/`: the gestures, the ring's layout and the height handle.

## Tests

- `src/checks/ar-gestures/*.test.ts`, `playwright-tests/ar-gestures.spec.js` (real touches on the desk view, at a phone's size).
- Tracking, sunlight and how it feels in the hand only a phone can show.
