# scene-player.ts

## Purpose

What is seen and heard of a scene in AR: its figures at the play head, their voices, and the person's own figure during the count, or for as long as it is led.

## Public API

- `createScenePlayer(options) -> ScenePlayer`
  - `object` - to be put on the stage.
  - `enter()`, `leave()` - AR begins and ends. `leave()` is silent and holds no take, no picture and no figure.
  - `sync()` - holds the takes the scene has now, and makes the figures of those who are in it; while a place for the stage is looked for only their movement.
  - `castMiddle() -> [x, z] | "reading" | "nobody"` - the mean of the places on the floor where the figures are first seen: what lies on the ring meanwhile.
  - `play()` - from the play head, or from the start when it is at the end, as soon as the takes are read.
  - `playAt(s)` - from exactly `s` to the end of the scene, also while a take waits for its decision: where a speech was moved is heard, wherever that take lies. At the end of the scene it stands still, and does not begin again. With an open sheet it ends with the next take of its character, as after a `seek`.
  - `hold() -> boolean` - stands still for a finger on the strip, and says whether it played or was about to, so that the strip can let it go on.
  - `loudnessOf(takeId)` - how loud the recorded voice of a take is at each second (`take-media.ts`); `null` before it was read.
  - `speeches()` - what is said in each take of the scene and in the one that waits (`speech-blocks.ts`), by its id; `null` for one that is not read yet or cannot be decoded. What the rules for moving and cropping a speech need.
  - `pause()`, `seek(s, isHeld?)`, `headS()`, `isPlaying()`. A held `seek` starts nothing; the one that ends it goes on with what was going on before the finger came: with a scene that waited for its takes, it waits for them.
  - `heardS()` - the second that is heard now, below 0 while a scene is about to begin; `null` while nothing plays. `headS()` is never below 0.
  - `ready()` - wakes the sound, and resolves when the kept takes are read, as far as they can be.
  - `runUp(headS, leadS) -> seconds | null` - lets those who play along with a take that begins at `headS` play from `leadS` before it, until something else is asked. Gives the seconds until they are heard at `headS`, of which the sound's own delay is at most 1; `null` when nobody plays along.
  - `jointAt(pose, stand, led?) -> Joint | null` - how a take that begins now is joined to the one it goes on from (`joint.ts`); `null` when it goes on from nothing, or that one cannot be seen.
  - `editAt(actorId) -> Edit | null` - what a change to this figure at the play head would change (`actor-path.ts`); `null` while it is not on.
  - `standsAt(actorId) -> PlacedFigure | null` - how it stands at the play head now, with what is tried on it; `null` while it is not on. `shown()` may be a frame older.
  - `preview(change | null)` - shows the scene as this action would make it, without making it.
  - `makeVoiceAgain(actorId)` - tries a voice of this actor again that could not be made.
  - `shown()`, `viewer()` - the figures and the phone of the last frame.
  - `frame(frame, surfaceY, led?)` - every frame of AR. `led` is the own figure while it is led. `surfaceY` is how high the person's own figure would stand.
- None throws. A take that cannot be read is told through `onStatus`, which also hears how long each could be in the scene, and whether some of the way of a led figure is missing (`isWayShort`).

- `options.pictures` - `{ read, decode }`, where the pictures of the play's own figures come from (`own-looks.ts`).
- `options.ranS()` - the second of the recording that runs; asked for only while somebody acts with the text.
- `options.openWorkshop`, `onMaking(actorIds)`, `onVoiceFailed(actorId, voice, error)` - for the changed voices (`voice-cast.ts`).

## Invariants & assumptions

- **While a place for the stage is looked for the scene is shown by ghosts**: each figure of the kept takes, however many, as it is first seen in the scene, with its base, pins and correction. They are pale, stand still and say nothing. The edge of the stage is not seen, since the ring is another point.
  - Only the movement is read for that (`readMovement`), no voice is read or decoded. `castMiddle` says `reading` until all of it is known, or the ghosts would jump as one more came.
  - One whose files are gone is left out, and one whose own picture is missing is drawn as it will play. A take that waits for its decision is not among them.
  - The movement is held until the whole take is read, so that the figures are there at once after the stage is placed and their voices follow.

- **An own figure is drawn at its height, by its own picture**, everywhere here: in play, during the count, as a ghost and at its pins. Its size comes from the play, so its takes play and its place is known before the picture is read; until then it is heard and not seen. One whose picture is missing or broken is an outline with its name, and so is one of whose picture no figure can be made, which the log says.
  - **None is made during a recording.** That takes several frames, which would be missing in the movement for good. A picture that comes then waits for the first `sync` after it.
  - A figure without mouths nods and stretches with the voice (`talk-motion.ts`), only while it is heard, and not during the count.
  - Another figure for an actor, or another height, is seen in the next frame. No recording is read again for it.
- **A take is heard in the voice of its actor**: every take of it, cut and continued ones too, and one that is recorded later. The recording stays what it is, and the mouth follows the recording.
  - Until a changed voice is made the one before is heard, or the recording. Playing does not wait for it: a phone may need seconds for a long take, and the mouth and the way can be judged meanwhile.
  - Asked for every 0.25 s, in this order: the actor whose sheet is open; then what is heard from the play head on; then what lies before it.
  - While the person holds to compare, the takes of that actor are heard as recorded.
- **A rest that lasts another time, and a crop, are heard as `rest-sound.ts` says**: with the quiet of the same take, in whatever voice it is heard. That is decided as playing begins. A scene that is changed while it plays goes on as it was, until it is played anew.
- **The movement of a take is corrected as its actor has it** (`movement.ts`), before joints and pins are laid over it: a pin is a difference to that. When a correction is switched, a pinned figure therefore turns upright with the rest of its take, and its place moves by no more than the shake that is smoothed away. A joint is made from the recordings as they are, since it is written once and the correction may be another one tomorrow.
- **With an open sheet the takes of its character play one after the other** and again from the first; what lies between them is left out. Closed, the scene plays to its end as before.
  - A play head that is moved meanwhile plays on from exactly there, also where that character is silent: up to the end of its next take, or behind the last one to the end of the scene.
- **Who is muted** (`mutes.ts`) runs along in silence: its figure and its mouth move, and it is let in again in the middle of a sentence. It is so also for those who play along with a take that is recorded. A take that waits for its decision is always heard, or a forgotten mute would look like a microphone that failed.
- The way in which voices are changed (`voiceWay`) goes along with what the cast is asked for: another way is another voice.
- The sound's clock leads and the figures follow it (`scene-sound.ts`).
- A play that was asked for before something else does not begin afterwards.
- A call or a locked screen stops the phone's sound. It is asked to go on when AR begins, when something is played and before a count. Nothing waits for its answer, which may never come.
- **A take whose files are gone is left out and the others play.** Its status is `missing`.
- **A figure is there from its first take to the end of the scene** (`actor-path.ts`), but not the one the person is acting.
- While a take is counted down the others play up to it, each voice at its figure. Before second 0 they stand at their first pose and are silent.
- **A take begins at the second that is heard.** `runUp` counts in how long the sound needs to come out, and the recorder waits for `heardS()`. Without that every voice would lie as much too late against those it answers.
- The voices that play along come out of the loudspeaker while the microphone listens. What of them gets into the take is up to the browser's echo cancellation or to headphones.
- **During the count the person's figure stands where it will play.** One that goes on from a take stands where that one is cut, as its pins put it, wherever the person is. Any other stands where it would if the take began in this frame, put to where the base of its actor puts it; not when the person stands nearer to that place than to where the figure was first recorded: there the take will stay as it is acted. A take that waits for its decision is shown by the same rule. While the take runs it is not shown: the person is it.
- **A figure that is led is shown where it is led, in the count and in the take**, whatever a base or a joint makes of that later: the person leads it through the room they see. Where it was acted is judged by the ground below it, for it may hang in the air.
- **While somebody acts with the text of the play** (`session.script`) there is no common play head. Each other figure is at its own second (`script-stage.ts`), and a voice begins when the text comes to its line (`script-voices.ts`). `runUp` gives `null`, as nobody plays along before the first line.
  - A voice that has begun runs to its end, also after "Cut in", and is stopped only when the text goes back or the take ends.
  - What takes without lines say is not heard then. Their figures stand where they begin.
- A take that waits for its decision is seen also before its start, so that there is something to look at.
- The takes that others go on from are held too, also out of the bin: their recordings and pins still say where the later ones stand.
- While a take waits that goes on from another, that one is heard and seen as short as it would become, and what the new one replaces not at all.
- The ways of the figures are made anew only after a step and when a take has been read, and only those of the actors that this changes. Others who look at a changed one ask for its place in every frame.
- **A pinned figure is seen and heard at the same place**: the voice comes from the head of the figure that is drawn, also when that was moved, raised or made larger, and while it speaks.
- When the ways cannot be made, every frame says so again: a figure that stands on where it was would look like a pin that does nothing.
- Whom a figure looks at is asked for the same second, as that one stands without looking at anybody.

- **While nothing plays, the figure at hand is seen over the others, with its way and pale figures at its other pins**, at most the six nearest in time. While something is asked about it, or its sheet is open, it has a ring too; else the controls of `figure-hand.ts` lie there. The way as it was acted is seen beside it once pins have moved it by more than 2 cm. While the scene plays or a take is made none of this is seen. In a take whose place the phone never knew there is no way.
  - A way is looked at every 0.2 s, and while a figure is dragged at most 300 times. With 0.1 s it takes about twice as long and looks the same.
  - What a frame costs while a figure is dragged, on a desktop, in the middle of three pins, two actors with a take of 180 s and three pins each: 5.4 ms when all ways were made anew at 0.2 s, 3.4 ms with only its own, 2.3 ms with each moment between two pins looked up once, 1.6 ms with 300 looks. A finger that rests costs nothing more (0.02 ms, `looksLike` in `pin-edit.ts`).
- While nothing plays a figure stands without moving by itself, so that it can be aimed.

## Example

```ts
stage.content.add(player.object);
player.sync();
player.play();
```

## Tests

- `scene-player.test.ts` - playing from an exact second, and standing still for a finger; what is said after a longer rest; a speech pulled into the end of another actor's, and that undone; how long a take waits for the others, up to the longest wait, and for nobody; what plays before a take, and the silence before second 0; a pinned figure and its voice; a take that goes on from another, in the count and in review; a king who was put elsewhere, in the count and in a take that waits; the figure at hand, its way and its pins, a change that is only shown, and whose way is made anew for it; changed voices, in which order they are asked for, the loop of an open sheet and jumps in it, who is muted, the two ways, the ghosts of a scene whose stage is not placed, a corrected movement, and own figures: read, missing, exchanged, made taller; a figure of the play's own: its height, a picture that is lost, late, comes in a recording or of which none can be made, and that all go when AR is left.
- `theater-director-text.test.ts` - a recorded line is heard, and only that one, in a take that is acted with the text.
- `theater-director.test.ts` - through the whole flow: during the count, a second take while the first one plays, also after the phone's sound was stopped, in review, a missing take beside others, play and pause, leaving AR.
