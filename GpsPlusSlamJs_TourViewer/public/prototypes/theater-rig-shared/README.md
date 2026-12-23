# Theater rig: the shared harness

What the three `theater-rig-*` variants and `theater-rig-compare/` have in common: the motions, the figure, the mapping from a head to a figure, and the stage. A variant adds only its `rig.js`.

## Files

- `stage.js`, `stage.css` - the stage and its controls: `mountStage({ title, back?, note?, rigs })`; `note` is a short line beside the title.
- `tracks.js` - the five head motions, a port of `src/theater/synthetic-head-motion.ts` held to it by `tracks.test.js`, and the phone's own tilt.
- `pose-mapper.js` - the meaning of the four sliders, so that the variants differ in how they draw a pose and not in how they read it.
- `king-sheet.js` - the four-pose sheet, `dieCut`, and the king's colours and painters for a variant that draws more of him.
- `index.html`, `stand-in-rig.js` - harness only: the stage with a plain card in place of a rig, to check the stage itself. `theater-rig-compare/index.html?demo=1` shows the same card three times.

## The rig contract

    export function createRig({ sheet, size }) {
      return { object3d, update(headPose, dt, params), dispose() };
    }

- Metres, seconds, radians, unless a name says degrees.
- **Axes:** at yaw 0 the figure looks along -Z, its right hand is towards +X, up is +Y. A three.js plane faces +Z, so the front picture needs half a turn (`mesh.rotation.y = Math.PI`).
- **Turns** are Euler angles in the order `YXZ`: yaw (+ turns to the figure's left), pitch (+ looks up), roll (+ tilts to its left).
- `sheet` - `{ canvas, cells, poses, layout }`: `cells[i]` is `{ x, y, w, h }` in px of `poses[i]` (idle, talk-a, talk-b, beckon). `layout` holds heights as parts of a cell from its top.
- `size` - the figure's height: a cell's full height is `size` metres (1.7 or 0.3).
- `object3d` - its origin is on the ground between the feet, at the stage's origin. The stage adds and removes it, and sets its `visible`.
- `headPose` - `{ position: Vector3, quaternion: Quaternion }`, read only. At rest the position is `(0, size * (1 - sheet.layout.headCentre), 0)`, the painted head's centre. The figure walks on the spot: the ground moves, the position does not travel.
- `dt` - 0 while paused, when the viewer may still walk around, so draw from the pose and the viewer every time.
- `params` - `deadZoneDeg` (0 to 90), `followRate` (rad/s, the fastest the body turns), `bodyShare` (0 to 1), `bobHalfLife` (s), and `viewer`, the viewer's place on the stage (`Vector3`, read only).
- `dispose()` - optional. The stage makes a new rig at every change of size or motion.
- A rig imports three.js and these shared files only, so a chosen one can move into the app as it is.

## The pose mapping

`createPoseMapper({ size, headY })`, then `update(headPose, dt, params)` once a frame:

- `bodyYaw`, `bodyPitch`, `bodyRoll` - the whole figure, turned about its feet.
- `headYaw`, `headPitch`, `headRoll` - the head against the stage, not against the body.
- `neckYaw` - the head's yaw against the body.
- `bob` - stretch (+) or squash (-) of the figure; `lift` - the feet's height above the ground. Together they are the head's rise. A rise over 3 % of the height is a hop and lifts.
- `headLag` - what to add to the head's height, at most 4 % of the figure's height.

The dead zone shrinks in proportion to the figure below 1.7 m; `deadZoneInEffect(deg, size)` gives the real one, and the slider shows it. The body's turn starts and stops softly (half-life 0.08 s), which may leave it up to about 4 degrees past the dead zone at the start of a turn at 3 rad/s. The head's way to the side is not in the mapping: the body's roll about its feet already carries the head there.

## Where the head ends on the sheet

Measured on the painted sheet, the same in all four poses: the head starts at row 29 of 1024 and the narrowest rows, the bare neck, are 314 to 349 (0.307 to 0.341 of the cell). The beard's tip reaches 0.32. **Cut at `layout.neck`, 0.33.** No hand reaches above 0.34.

## Checking a page

- The address sets the start: `?track=walk|look|nods|lean|hop&view=front|side|behind&size=person|squirrel`, and `&rig=0|1|2` on the compare page.
- `window.__theaterRig.seek(seconds)` plays the motion from its start and stops there; `setParams({ deadZoneDeg: 40 })` moves the sliders; `state.azimuth` is the viewer's way round in radians.
- "Adjust" has a switch that draws on the ground where the head looks: the truth to judge a figure against.
