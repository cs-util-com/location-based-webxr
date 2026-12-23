# ar-gestures.ts

## Purpose

Wires `ar-gestures.html`: start AR, find the floor, show the scene; or the same scene without AR (`?view=desk`).

## Public API

- `startArGestures(doc, search)` - call once on the loaded page. Never throws; each failure becomes a text of `TEXT`.
- `floorIn(poses, phoneY)` - the height of the first hit that is a floor. Exported for its test.
- `yawOf(phone)` - the way the person looks, from the phone's matrix. Exported for its test.
- `TEXT` - every word the code shows.

## Invariants & assumptions

- The floor is a surface that faces up, at least 0.9 m below the phone: no wall, and no table under a phone held at chest height. A phone held lower than that finds no floor; after 5 s without one the hint says how to hold it. The scene is placed once, under the phone and along its view; the hit test then ends.
- `yawOf` holds from a level phone to 20 degrees past straight down. A phone turned 10 degrees in the hand puts the scene up to 6 degrees off when it looks 45 degrees down, and 10 degrees off when it looks straight down.
- Each start has a fresh store and scene.
- Leaving AR in the middle of a gesture drops the scene; the browser sends no "finger up" then.
- In the desk view `window.__arGestures` gives the browser test the state and the places on the screen.

## Tests

- `ar-gestures.test.ts` runs the page's markup in jsdom with a fake session.
- `playwright-tests/ar-gestures.spec.js`: the desk view with real touches.
- Real AR (tracking, the floor, how it feels) only on a phone.
