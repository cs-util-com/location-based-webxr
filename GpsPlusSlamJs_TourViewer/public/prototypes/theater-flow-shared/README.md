# Theater flow: the shared parts

What the three `theater-flow-*` variants have in common: a room in place of the AR view, takes as data, the figures that play them back, and a log of states. A variant adds only its controls and its flow. `index.html` plays the parts without a flow (`?interrupt=1` works there too; on a desktop, `s` watches the last take, the squirrel's, from its front and `p` stands up).

Nothing here records: a take's motion and its voice levels are made in code.

## Starting a page

    const start = startingScene();
    const flow = createFlowLog({ variant: "a", start: start.interrupted ? "recovering" : "placing" });
    const room = mountRoom();
    const cast = createCast(room.scene);
    const player = createPlayer(start.takes);
    room.onFrame((dt) => {
      if (player.tick(dt)) { /* the end was reached in this frame */ }
      cast.show(player.on(), player.time, dt, room.camera.position);
    });

The page needs the import map for three.js and `flow.css`.

## Files

- `fake-room.js` - `mountRoom()`: the room and the phone in it. One finger looks around; two fingers, the wheel or the arrow keys walk.
  - `onFrame(run(dt))`, `onTap(run(point))`, `groundAhead()`: a point is `{ x, y, z }` on the floor or the bench, or null.
  - `phone()` - `{ x, y, z, yaw }`, ready as a take's `place`; `y` is the ground below the phone.
  - `setReticle(point)`, `setStage(point)` - the two rings; null hides one.
  - `look(dx, dy)` - turns the view as a finger's step on the room does, for a control that lies over the room.
  - `setEye(metres)` - how high the phone is held: `EYES.stand` 1.5, `EYES.crouch` 0.8, `EYES.low` 0.3.
  - `standAt(place, pitch?)` - back to where a take was acted; the height stays.
  - `watch(takeFrame(take))` - goes to where a figure is reviewed best: near its front, far enough for its whole height and way, off the furniture and not behind it, and where no other figure passes in front. Low for a small one. It knows the figures the cast shows, not a take that starts later in the scene. When the screen is turned it goes to the best spot for the new shape, until a finger, a key, `look`, `setEye` or `standAt` moves the phone.
  - `useTilt()` - lets the phone's tilt turn the view. Call it from a tap; it rejects with a sentence for the person.
  - `BENCH` - the low wall for the squirrel: `{ x, y, z }` is the middle of its top, 0.48 m up.
- `room-plan.js` - the ground plan and `reviewSpot`, the choice behind `watch`.
- `fake-takes.js` - data and time, no pictures.
  - `CHARACTERS` - king, jester, squirrel: `{ name, sizeM, motion, colour }`.
  - `createTake({ character, lengthS, startS?, place?, motion?, id? })` - `place` is `{ x, y?, z, yaw }`.
  - `createPlayer(takes)` - `play(from?, until?)`, `pause()`, `seek(s)`, `setTakes(takes)`, `tick(dt)`, `on()`, `time`, `playing`. While recording: `play(from, Infinity)`, so that the end of the earlier takes does not end the new one. After its take a figure stands silent in its last pose, until the same character's next take starts.
  - `sceneLength(takes)`, `takesOn(takes, t)`, `takeStateAt(take, t)`, `takeFrame(take)`.
  - `saveTake(take)`, `exportScene(takes)` - wait 1.2 s and write nothing. `?fail=save` or `?fail=export` makes the first try fail with a sentence to show.
  - `startingScene()` - `{ stage, takes, interrupted }`. With `?interrupt=1` the king's take is kept and `interrupted` is `{ take, reason }`, the jester's take as far as it got.
- `sheets.js` - `paintSheet(character)`: the four-pose sheet of the king, the jester or the squirrel, without three.js.
- `cast.js` - `createCast(scene)`: `prepare(characters)` before the countdown, since making a figure can stutter; `show(takes, time, dt, viewer)` every frame.
- `thumb.js` - `onHold(area, down, up, look)`: a finger that rests on the stop area; one that slides more than 40 px is up, and the way beyond them goes to `look`, the room's. `SETTLE_MS`: how long after a change of state taps are ignored.
- `page.test-helper.js` - for the tests only: opens a variant's page without its picture.
- `flow-log.js` - `createFlowLog({ variant, start })`: `go(to, event, detail?)` reports every change of state. The state is also on `<body data-flow>`.

## The squirrel

It is acted by moving the phone itself, so choosing it lowers the phone: `setEye(EYES.low)`. From standing height a 30 cm figure nearby is seen from above and cannot be read. Review it with `watch(takeFrame(take))`, and stand up again with `setEye(EYES.stand)`.

## Names of states and events

The three logs are compared, so a variant uses these names where they fit and adds its own where it needs more.

- **States:**
  - `placing` - pointing at the spot for the stage
  - `choosing` - picking the character to play
  - `ready` - the character is set, nothing runs
  - `countdown` - the take is about to start
  - `recording` - the take runs, earlier takes play along
  - `reviewing` - the take just made plays back, not kept yet
  - `saving` - keeping it takes a moment
  - `kept` - the take is saved
  - `retake` - the take is dropped, the same character goes again
  - `takes` - looking through the takes that exist
  - `recovering` - a cut-off take waits for a decision
  - `exporting` - the scene is being written to a file
  - `exported` - the file is there
- **Events:** `place`, `choose`, `record`, `countdown end`, `stop`, `timeout`, `interrupt`, `keep`, `retake`, `delete`, `undo`, `play`, `recover`, `discard`, `export`, `done`, `failed`, `back`.
- **Where the variants differ,** so that the same name in two logs is not taken for the same step:
  - `recover` leads to `reviewing` in A and B, but to `saving` in C, whose button keeps the take at once.
  - `discard` leads to `ready` in A, but to `retake` in B and C.
  - `exported` is left by `done` to `ready` in A, by `back` to `takes` in B, and by `back` to `ready` in C.
  - The cast is opened by `characters` in A, `next` in B and `open roles` in C.
- The log's button is hidden in `countdown` and `recording`, so use exactly these two names.

## Limits

- **The talking mouth reaches into the rig.** The figures are the warped-picture rig (`theater-rig-b-warped-sprite/`), which draws the idle picture only. `cast.js` exchanges the front picture through `object3d.children[0].material` after each update, so a change inside that rig can break it. The real rig takes the pose as an input.
- The jester and the squirrel are painted over the king's sheet; the jester's neck and hands are green from that.
- A walk and a hop go round in a small circle. Where that would lead through a wall or off the bench, the figure slides along the edge instead. It still walks through the furniture.
