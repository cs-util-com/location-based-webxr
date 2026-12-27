# strip-fingers.ts

## Purpose

The fingers on the lanes of the open strip: tells a tap from a pull, a slide, a scroll and two fingers that zoom, and hands on what is meant.

## Public API

- `listenToFingers(area, options) -> StripFingers` - `area` holds the finger, so it has to stay on the page while one is down.
  - `options` - `camera`, `xOf(event)`, `targetOf(event) -> Target`, `rows()` (what goes up and down), `isOn()` (whether the lanes have a view now), `on`.
  - `on` - `down()`, `grab(spot) -> boolean`, `pull(byS, nearS)`, `drop()`, `letBe()`, `scrub(x, isHeld)`, `rest(isTaken)`.
  - `isDown()`, `reset()`, `frame(dt)` - in every frame.
  - `tapped() -> { target, x } | "slid" | null` - what the last finger tapped, once. To be asked when the click comes: the browser tells that of the box that held the finger.
- `Target` - a `LaneTarget` of `strip-targets.ts`, the `ruler`, a `pin`, or a `button` that hears its own tap.
- None throws.

## Invariants & assumptions

- **What a finger does is decided once**, when it has moved: 4 px sideways on something that can be pulled, else 8 px.
  - On a speech, its grip or a handle it changes the play. When `grab` refuses, it moves the lanes instead.
  - On the time marks it moves the play head.
  - Up or down, when not all lanes fit, it moves those; `touch-action` is `none`, or the browser would take two fingers that zoom for such a slide.
  - Anywhere else it moves the lanes, which slide on when it was fast.
- **A second finger zooms**, unless the first one is changing something. The one that stays goes on moving the lanes. With the first one on a button both mean the lanes, and `down` is called then.
- It is held from the start, but on a button: whatever is drawn anew under it, its end is heard. One that leaves a button and the lanes is forgotten.
- A click after a pull or a slide is `slid`: of a mouse the browser tells one.
- **A finger that the phone takes away** changes nothing, and its `rest` says so.
- After a finger that rested long the browser tells of no click: `rest` comes 120 ms later then.
- A finger that catches sliding lanes is no tap.
- While something is pulled near an end of the lanes they go on, but only when the finger went there on its way.

## Example

```ts
const fingers = listenToFingers(area, {
  camera,
  xOf,
  targetOf,
  rows,
  isOn,
  on,
});
fingers.frame(dt);
```

## Tests

- `timeline-strip.test.ts` - each of them on the strip itself.
- `playwright-tests/theater-desk.spec.js`, `theater-speeches.spec.js` - with the touches of a browser.
