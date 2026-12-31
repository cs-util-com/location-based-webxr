# `measuring/wire-measuring.ts`

## Purpose

The measuring mode of a running recording: ties the Measure button, the controls, the store and the XR frames together.

## Public API

- `wireMeasuring({ store, app, button, now?, timeOriginMs?, vibrate? }): Measuring`. Once per page.
  - `button` opens the mode. It loses its class `hidden` only while a recording runs, up to the first step of Stop.
  - `onXrFrame({ pose, elapsed })`: hand it to `registerXrFrameUpdate` in every AR session. Does nothing while the mode is closed.
  - `dispose()`.

## What it does

- **A shot** waits up to 0.6 s for a still hand, then takes the averaged ray (`steady-aim.ts`), asks `point-end.ts` whether the point is done, and dispatches both in one action.
- **A second tap** within 0.4 s of a shot, of a warning or of "Undo shot" is taken as part of the first. Another button takes back a shot that still waits.
- **From a place where a shot adds nothing** the first press says so, and how to shoot anyway; a second one within 4 s shoots anyway. Such a shot ends no point before the fifth.
- **When the tracking moved** (`measuringMode.frame`) the rays of the open point are dropped with a message. This is asked at every frame, because undo can bring back a point from before the move.
- **While the view is lost,** or the phone only guesses its position, nothing is shot and the controls say that the view is lost. The shots so far stay: the guess ends in the same frame, and a jump that nobody reported shows as shots that do not match.
- **Exit measuring** drops an open point and asks nothing: everything measured is in the recording.

## Invariants and assumptions

- **Nothing in here reaches the recording.** Every press, frame and store change is guarded. A failure is logged and closes the mode, which brings Stop and the other controls back.
- **Every dispatch comes from a press or a frame, never from the store listener:** an action dispatched inside another one would be recorded in the wrong order.
- A move of the tracking is known only as far as the relocalization feed sees it. A jump after a gap of more than 0.5 s without a lost pose in between is not seen, and a length across it is not marked.
- A press does what the person sees, not what a newer frame would say.
- What was measured and what is open is in the store. Here are only the last moment of aiming and timers.

## Example

```ts
const measuring = wireMeasuring({ store, app, button });
registerXrFrameUpdate(measuring.onXrFrame);
```

## Tests

- `wire-measuring.test.ts`: shots, messages, cards, lost and moved tracking, failures.
- `main.measuring-wiring.test.ts`: the whole app, from the button to Stop.
