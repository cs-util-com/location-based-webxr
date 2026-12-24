# Theater pins A: the timeline leads

Correcting an acted take afterwards. The squirrel was acted with the phone in the hand and never reached the table or the chair. Stop the play, drag the squirrel to where it belongs at that moment, play on: that is a pin.

- **The strip is the main tool.** One lane per character; a pin is a numbered dot on the take. A thumb anywhere on the lanes drags the play head, which holds on to a dot when it comes near. A tap on a dot goes to its moment and selects its figure.
- **The play head says what is edited.** On a dot, a move changes that pin; anywhere else it makes a new one. There is no editing mode besides that. The few actions of a pin (look at, tilt head, remove) grow out of the dot in one small strip.
- **In the room:** one finger on a figure moves it, and it lands on what is under it; beside a figure it turns the view. Two fingers near the figure size and turn it, elsewhere they bring the view closer. With a mouse: the wheel over the figure sizes it, with Shift it turns it.
- **Striped parts of the take:** there the figure hangs in the air, because it was pinned near an edge and its steps lead beside it. From the middle of the table they do not appear.
- **Small arcs on the take** are the jumps that come by themselves before a pin.
- **In the room** the golden dots are the way as corrected, the pale ones the way as acted.
- **Undo** takes back every change, "Start over" included, and goes to the moment of the change.
- **"Show me"** plays a finished example with three pins. Your own pins wait untouched behind "Back to mine".

## The rules of motion (`pins.js`)

The recording never changes. A pin holds the difference to it: shift, turn, size, nod, roll, and whom the figure looks at. Each picture is worked out from the recording, the pins and the moment alone, so a seek shows what playing shows.

- One pin: the same correction for the whole take. Before the first and after the last pin the nearest one holds.
- A pin that raises the figure keeps it within 0.25 m of the pin's place: small steps stay as acted, longer ways are softly limited. At the pin's moment it is exactly at the pin.
- Two pins that both leave the figure on the floor, and the recording walks far enough in between: the correction grows with the walked way.
- Every other case: the first correction holds, then the figure jumps, above both ends, and lands at the second pin's moment. So it does between two raised pins of the same height; raised pins closer than 0.1 m blend.

The constants:

- `JUMP_RISE_M`: 0.1 m; a correction higher than this raises the figure; more difference in height than this is a jump
- `JUMP_S`, `JUMP_REACH_M`: 0.6 s, 0.8 m; one jump; longer ways take several
- `STAY_M`: 0.25 m; how far a raised figure gets from its pin's place
- `SAME_PLACE_M`: 0.1 m; raised pins nearer than this blend
- `JUMP_ARC`, `JUMP_ARC_MAX_M`: 0.35, 0.18 m; how high a jump rises above its higher end
- `STILL_MPS`: 0.09 m/s; slower is a hand's sway, not a walk
- `WALK_MIN_M`, `WALK_CARRIES`: 0.2 m, 3; "moves in between": at least this far, and at least a third of the change
- `LOOK_S`: 0.4 s; turning to whom it looks at, done at the pin
- `SLOW_TURN_S`: 2 s; the slow part of the recorded turn, which a look replaces
- `PIN_NEAR_S`: 0.3 s; a stop this near to a pin means the pin

None of them was tried on a person or on a real recording.

Added to the rules where they were silent:

- `WALK_CARRIES`: a large change over a tiny walk would slide the figure along, so it counts as standing.
- A jump of several hops lands on the furniture in between. In AR that needs to know the surfaces along the way.
- A pin that changes only turn, size or tilt blends over one jump's time without hopping.
- A size and turn by two fingers ends a "look at" of that pin once it turns.

## What is real and what is faked

- **Real:** the pins' maths, the gestures, undo, the example, the path, the stripes and the arcs.
- **Faked:** the room, both takes (`performance.js`, 20 s each, made in code), the voices (levels that move the mouth, words as bubbles, no sound). Nothing is saved; a reload starts over.

## Known weaknesses

- A raised figure pinned less than 0.25 m from an edge can still step beside it; the stripes show where.
- The finger covers the small figure while it is dragged; only the ring around it stays visible.
- The dots of two pins less than about two seconds apart overlap on a phone held upright.
- A pin cannot be moved in time; remove it and pin again.
- Jumps are thrown through the air without looking for what is in the way.

## Files

- `pins.js` (tests: `pins.test.js`), `set.js` the ground plan (`set.test.js`), `history.js` undo (`history.test.js`)
- `performance.js` the takes, `figures.js` the figures, `room.js` the room and its fingers, `strip.js` the strip, `main.js` the page
- From other prototypes: the rig, the king's picture, the voice's pictures and the two-finger maths
