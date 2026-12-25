# Theater pins B: the path in the room leads

A throwaway UX prototype for correcting an acted figure after the recording. A person has acted a squirrel by carrying the phone; its way should lead from the floor to the table and on to the chair, but it was carried past both. Here it is put right.

## The idea

- **The way is a thing in the room.** Paw prints where the squirrel walks, a pool of light where it stands, beads where it hops. A tap on it brings the play to that moment.
- **Pins are figures, not marks.** Every pin stands in the room as a see-through squirrel with its time above it, exactly as it will be there. Dragging it changes the pin; the time line below shows the same pins as small dots and is only for time.
- **Moving is pinning.** There is no edit mode and no "add pin". Dragging the squirrel stops the play and pins it at this moment.
- **What can be done is at the squirrel.** While paused, a ring around it holds Turn, Tilt head and Look at, and at a pin Remove pin. Turn and Tilt work by dragging from the handle; two fingers on the squirrel turn and resize it.
- **One pin moves everything, and this is seen:** the whole trail goes with the finger, drawn together when it is put on furniture, and the way as it was acted stays on the floor as a pale dotted line, so nothing looks lost. When the first pin lifts the start off the floor, a pale squirrel at the old start asks "Start down here?"; one tap pins it there.
- **Show me** plays a finished example with three pins. The person's own pins wait and come back with "Back to mine". Start over can be undone like every other change.

## What is real

- `motion.js` - the pin mathematics, pure, with tests in `motion.test.js`. A pose is a function of the recording, the pins and the moment, with no memory, so a seek and a play-through agree.
- `surfaces.js` - what a figure can stand on and where a dragged one lands, with tests.
- `trail.js`, `main.js` - the trail, the gestures and undo.

## What is faked

- The room, the take (`recording.js`) and the voices: subtitles and moving mouths, no sound.
- The squirrel is 0.46 m tall instead of 0.3 m, so that a thumb can hold it.
- Nothing is stored: a reload starts anew.
- Only the squirrel can be moved, and there is one figure to look at.
- The ghosts are full figures, each with its own pictures; many pins would need shared ones.

## The rules of motion, and their constants

- **Between two pins** the change is spread over the walking when neither of them raises the figure and it walked far enough. In every other case it jumps, also between two raised pins of the same height, such as from the sofa to the chair.
- `LEVEL_M` 0.1 - a correction by more height than this raises the figure. Two raised pins closer together than this blend.
- `WAY_PER_CHANGE` 1 - the way walked must be at least this many times as long as the change.
- `RAISED_REACH_M` 0.25 - while a pin raises the figure, its acted steps are softly limited to this distance from the pin's place.
- `STILL_M` 0.15 - the recording walked less than this between two pins: it stood, so it hops.
- `STILL_SPEED_M_S` 0.05 - slower than this does not count as walking.
- `HOP_S` 0.6, `HOP_REACH_M` 0.8 - one hop; longer ways take several, each landing on what is below.
- `HOP_CLEAR_M` 0.16 - how far a hop clears the higher of its ends.
- `SAME_PLACE_M` 0.02 - pins this close differ in turn or size only: no hop.
- `PIN_NEAR_S` 0.3 - a change this close to a pin changes that pin.
- `LOOK_BLEND_S` 0.4 - how long a look takes to change before a pin.
- `SLOW_TURN_S` 2 - the acted turn averaged over this window gives way to a look; what is quicker stays.
- Pins too close together for all their hops make the hops quicker.

## Limits of these rules, seen here

- **A pin near an edge:** the 0.25 m around the pin's place do not know the furniture, so a long acted walk can still lead a little over the edge there, and by 3 cm on the small chair.
- A turn changes where the figure looks, not the direction of its path, so after a large turn it walks sideways.

## Checking a page

`window.__pins` holds `player`, `state`, `motion`, `room` and `poseNow()`.
