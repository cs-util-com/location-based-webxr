# Measuring with rays (shared core)

A person aims a crosshair at the same spot from several places and fires a ray
each time; the point is where the rays meet. Points form a line, and a line that
returns to its first point closes an area.

`index.html` is a check page with a plain button for everything here. A variant
brings its own trigger, guidance and look, and leaves the rules to this folder.

Units: metres, degrees, `[x, y, z]` arrays with y up.

## A page in short

```js
import { createMeasuring } from '../measure-shared/controller.js';
import { createDrawing, nearestOnScreen } from '../measure-shared/draw.js';
import { createLog } from '../measure-shared/log.js';
import { readSettings } from '../measure-shared/settings.js';
import { canStartAr, createStage } from '../measure-shared/stage.js';

const settings = readSettings(location.search);
const log = createLog({ page: 'my-variant', settings });
const measuring = createMeasuring({
  settings,
  log,
  onChange: render,
  onMessage,
});
const stage = createStage({
  overlay, // the element with all controls; AR shows only this
  settings,
  onFrame: () => drawing.update(stage.camera, stage.size()),
});
const drawing = createDrawing(stage.scene);
stage.on('frameMoved', (data) => measuring.frameMoved(data));
stage.on('worldChanged', () => measuring.clear());

fireButton.onclick = () => measuring.fire(stage.fireRay());
function render() {
  drawing.show(measuring.view());
}
```

- The import map must name `three` and `three/addons/`, as in `index.html`.
- The crosshair must be in the exact middle of the screen.
- The overlay gets `pointer-events: none` and its controls `auto`, or the simulated room gets no touch.
- `onChange` may come before `drawing` exists; `demo.js` shows the order that works.

## `controller.js`: what a person can do

`createMeasuring({ settings, log, onChange, onMessage })` gives:

- `fire(ray)` adds a ray and gives the quality it led to. A good point finishes by itself at the 4th ray (`finish`).
- `accept()` accepts the open point from 3 rays on (`accept`), a weak one too. The point keeps `acceptedAs: 'good' | 'weak'`.
- `finishLine()` ends the line. The next ray starts the next measurement; a distance is a line of two points.
- `choose(pointId)` sets the question for an existing point; `question()` is `{ pointId, measurementId, options, closeProblem }` or null.
  - `options` holds `'retake'` and `'delete'`, and `'close'` for the first point of the active line from 3 points on.
  - `closeProblem` says why closing is not offered for the first point: `'few-points'`, `'open-point'` or `'crosses'`.
- `answer(option)` does it; `answer(null)` is "never mind".
- `cancelRetake()`, `undo()`, `reopen(measurementId)`, `leave()` (drops the open point, keeps the line), `clear()`.
- `view()` and `state()`.

What happens by itself:

- The old point stays until a retake is accepted. Starting a retake drops the rays of another open point.
- Deleting joins the neighbours. An area with fewer than 3 points left becomes a line again.
- Closing also ends the line.
- Every step that does nothing gives `false` (or `null`), so a page need not check first.

Messages (`onMessage(name, data)`): `point-finished`, `rays-dropped` (the tracking moved: tell the person), `no-more-rays`.

## `view()`: what a page shows

- `measurements[]`: `{ id, isActive, isClosed, isUncertain, points, segments, totalM, area }`
  - `points[]`: `{ id, position, quality, acceptedAs, rays, epoch, isRetaken }`
  - `segments[]`: `{ fromId, toId, from, to, lengthM, levelM, heightM, errorM, isUncertain }`
  - `area` is null for a line, else `{ levelM2, planeM2, tiltDeg, deviationM, isBent, crosses, headline }`. Never show an area without saying which of the two it is; `headline` (`'level'` or `'plane'`) comes first. When `crosses` is true (after a retake or a delete) show no size.
- `active`: the line that new points go to, or null.
- `open`: the point being aimed at, `{ pointId, measurementId, rays, isRetake, quality }`, or null.
- `canAddRay`, `canAccept`, `canUndo`, `whyNotClose`.
- `errorM` of a length comes from its two points only. The drift of the tracking over a long way is not in it.

## `quality` (`solve.js`)

`{ state, reason, point, angleDeg, errorM, distanceM, residualDeg, residualsDeg, badRay, used, canAccept, isComplete }`

- `state` and its `reason`:
  - `none`: `no-rays`, `one-ray`, `same-view` (under 10 degrees), `behind-camera`, `too-far`, `degenerate`. There is no `point`.
  - `weak`: `few-rays` (two), `small-angle` (a step aside helps most), `large-error` (go closer or add a ray).
  - `good`: `ok`.
  - `conflict`: `views-disagree`. It cannot be accepted: one more ray, undo or drop.
- `errorM` is the expected error, about 95 % of points are closer. Good is up to the larger of 5 cm and 2 % of the distance.
- `badRay` is the index of a ray that clearly missed, known from 4 rays on. It is left out of the point, and does not count in `used`.
- `residualDeg` is by how much the worst used ray misses the point. Its limit is 1 degree, and more from closer than about 3 m, where 1 cm of position error alone is a large angle.

All limits are in `settings.js` and can be set in the address: `?finish=3&sigmaAngDeg=0.5&tremorDeg=0.3&positionNoiseM=0.01`.

## `stage.js`: the world

- `startAr()` from a tap, `endAr()`, `isAr()`; `canStartAr()` tells whether to offer it. `startAr` rejects with a reason to show.
- `fireRay()` for a shot and `currentRay()` for guidance; null while the tracking is lost. `{ origin, direction, axis, offAxisDeg, orientation, projection, timeMs, epoch, isAr, largestStepM }`
  - `direction` goes through the middle of the screen by the live projection. `axis` is the camera's own axis, and `offAxisDeg` the angle between the two.
  - `epoch` counts the moves of the tracking. Rays with different ones are never mixed.
- `steadiness()` is `{ isMoving, turnDeg, moveM }` over the last 0.3 s.
- `on(name, listener)`: `tap` (`{ x, y }`, in AR without a place; taps on buttons do not count), `trackingLost`, `trackingBack`, `frameMoved` (`{ reason, epoch }`, also after every loss), `worldChanged` (`{ isAr }`).
- `scene`, `camera`, `renderer`, `size()`.
- Simulated room: drag to look, two fingers or W A S D and the arrows to walk, Q and E for lower and higher.
  - `lookFrom(position, target)`, `truePoints` (by name), `simulate('lost' | 'back' | 'reset')`.
  - `nearestTruth(position)` of `room-points.js` names the closest known corner.

## `draw.js`, `shape.js`, `log.js`, `repeat.js`

- `createDrawing(scene, look)`: `show(view)` after a change, `update(camera, size)` in every frame, `group`, `dispose()`. `LOOK` lists the colours and sizes that `look` can replace. Finished points show through walls, so they can be checked from every side.
- `nearestOnScreen(items, camera, size, { x, y, radiusPx })` finds the item with a `position` next to the crosshair, or to a place on the screen.
- `formatLength`, `formatError`, `formatArea` write sizes the same way everywhere.
- `log.copyLog()` gives `{ isCopied, text }`. The controller logs rays, points and moves of the tracking; `log.addEvent(name, data)` takes the rest.
- `repeatOneMark(raySets)`: the scatter of one mark measured several times, and the aiming error of a ray per axis.
- `compareKnownDistance([{ a, b }], knownM)`: two marks measured from about 2 m and about 5 m, always from the same side. It also gives how far the crosshair sits beside the true axis. Three visits from near and three from far give that to about 0.15 degrees.

## Checked and not checked

- `node --test` in this folder runs the known answers. No gate runs them.
- Made-up rays with 0.3 degrees and 1 cm of error per axis, 20,000 tries: 3 rays over 60 degrees at 5 m miss by 3.7 cm in the middle case, and 95 % by less than 8.2 cm. The expected error says 7.9 cm.
- A ray 3 degrees off was blamed correctly in 63 % of tries with 4 rays, 84 % with 5 and 93 % with 6; a wrong ray in under 1 %. It went unnoticed in 26 % with 3 rays, 8 % with 4 and 2 % with 5; the rest is a conflict. A ray 2 degrees off went unnoticed in 63 % with 3 rays and 39 % with 4.
- These numbers rest on the assumed 0.3 degrees. With 0.6 degrees at 5 m a fifth of the points end in a conflict, and the expected error is half of the real one: measure the hand first.
- Real AR on a phone is not checked.
