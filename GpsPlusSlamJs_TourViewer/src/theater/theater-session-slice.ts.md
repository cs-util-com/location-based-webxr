# theater-session-slice.ts

## Purpose

The flow of recording a scene: in which state the person is, which event leads where, and what each step does to the takes. Flow and takes change in one step, so there is no moment in which a recorded take belongs to neither. The steps are those of the prototype page `public/prototypes/theater-flow-b-timeline`, plus AR and a microphone that come and go.

## Public API

- `stepTheater(state, event) -> { state, refusal }` - pure, never throws.
  - Possible: the new state, `refusal` is `null`.
  - Not possible: the same state object, and `refusal` says why, for the log.
- `theaterStepped(event)` - the same as an action. The page asks `stepTheater` when it wants to log the refusal.
- `scriptStepped(action)` - what happens in the text while it is acted: a tick of the clock or a tap, with the second of the recording as `now`. It leads to no other state, and changes nothing outside of `recording` or without a text.
- `theaterReducer` - state `TheaterState`, `{ document, session }`; `document` is that of `../theater-document.ts`. Its actions from outside the flow:
  - `sceneOpened` - only before the stage is placed, and not while a take waits.
  - `takeRecorded` - an interrupted take that was found. Before the stage is placed it waits for `place`; in `choosing`, `kept`, `takes` and `retake` it leads to `recovering` at once. Not while another take waits.
  - `sceneDeleted`, `sceneLeft` - only in `not-in-ar`; everything begins anew, so no step and no chosen character of one scene reaches another.
  - `sceneNamed` - only in `not-in-ar`.
  - `pinSet`, `pinRemoved`, `baseSet`, `settingsSet` - in `choosing`, `kept` and `takes`, and not during a purge: while a take is made or decided about its figures stay where they are.
  - `speechMoved`, `speechCropped` - there too, and in `recovering` and `reviewing`: the take that waits moves along, and `headS` with it. In those two an `undo` means another take, so such a step is undone after the decision. `MAY_EDIT` names all of these states, for whoever shows such a change before it is made.
  - `linesMatched` - in `ready` and `retake`: somebody has looked at which lines an improvised take says.
  - `actorAdded`, `actorRemoved`, `actorRenamed`, `actorRecast`, `figureChanged` - in `not-in-ar`, `choosing`, `kept` and `takes`, and not during a purge: `mayCast(state)` says whether it is so. Whoever is played or picked and is not there any more is let go of.
  - `settingsWithdrawn` - at any time: that a voice cannot be made is known late.
  - `takesPurged` - at any time; ends what `purgeBegun` began.
  - Every other one is ignored: the scene changes by steps.
- `goesOnFrom(scene, takeId, headS) -> takeId | null` - that take, if one from `headS` can go on from it: it is in the scene and `headS` is inside it or at its end, with at least 0.3 s of it left.
- `takeFrom(state, headS) -> { headS, continuesId, script? }` - where a take of the actor at hand begins with the play head there, and what it goes on from: with a text at 0 and from nothing. `record` goes there, and the files of the take say the same, or a take comes back at another second after a crash.
- `purgeBegun()` - the files of takes are about to be deleted. Until `takesPurged`, which has to follow whatever came of it, `undo`, `redo` and `open bin` are refused in every state.
- `session`
  - `state` - `not-in-ar`, `placing`, `choosing`, `ready`, `retake`, `countdown`, `recording`, `recovering`, `reviewing`, `saving`, `kept`, `takes`, `exporting`, `exported`.
  - `actorId` - who is played; `null` once that actor is not in the scene. `againId` - the take that is made again; `null` once it is not in the scene. `pickedId` - the take that was tapped.
  - `continuesId` - the take that the next one goes on from; `null` once it is not in the scene. `joint` - how the take that is recorded is joined to it.
  - `headS` - where the next take or the one that is looked at starts, seconds in the scene. The page moves the play head there:
    - after `choose`, `discard`, `retake`, `continue` and `done` of a take;
    - when `reviewing` begins, to play the take, and when `recording` begins.
    - After every other step the play head stays: an interruption, `back`, `open`, `next`, `select`, `delete`, an undo or redo of the scene.
  - `takeId` - the take that is being recorded.
  - `movesFrom` - where the person was when they began to look for another place for the stage; `null` else. `stagePlaced` stays true meanwhile.
  - `stagePlaced`, `micOpen`, `isPurging`.
- `FlowEvent` - what the page reports. With more than a name:
  - `choose { actorId, headS }`, `record { headS }` - `headS` is where the play head is.
  - `countdown end { takeId, joint?, isLed? }` - the id of the new take, what ties it to the one it goes on from, and whether its figure is led.
  - `continue { headS }` - the picked take goes on anew from there. Refused where `headS` is neither in it nor at its end, or less than 0.3 s of it would be left.
  - `bring rest { recordedS }` - the picked take, which was cut, goes on again up to the end of its recording, which is `recordedS` long.
  - `stop`, `timeout`, `interrupt`, `ar ended`, `mic closed { recordedS }` - how long the recording had run; any number where none runs.
  - `back { pick: true }` - only lets go of the picked take.
  - `done`, `failed { takeId }` - the take that was saved, or `null` for the export. `done { asActed }`: the take was acted where its actor had been put.
  - `undo` - brings back a dropped take, or in `choosing` and `takes` takes back the last change.
  - `open bin` - looks at the takes in the bin that no undo or redo leads to, the last one first; `undo` then leads to the next one.

## Steps

- `not-in-ar`: `enter ar` to `placing`; `undo`, `redo` stay, and are about the last change.
- `placing`: `place` to `recovering` when a take waits, else to `takes` when the scene has some, else to `choosing`.
- `placing` after `move stage`: `place` and `back` to where that was asked for, or to `recovering` when a take waits. Nothing else is changed, and no other scene is let in.
- `choosing` and `takes`, once somebody stands on the stage: `move stage` to `placing`.
- `choosing`: `choose` to `ready`; `select`, `undo`, `redo` to `takes`; `open bin` to `reviewing`; `back` to where the takes were opened, to `takes` when nobody is chosen but somebody else has takes, or to `placing` while there is neither.
- `ready` and `retake` (a dropped or an old take of the character is there): `record` to `countdown`; `open` to `takes`; `undo` to `reviewing`.
- `countdown`: `countdown end` to `recording`; `back`, `interrupt`, `mic closed` to `ready` or `retake`.
- `recording`: `stop`, `timeout` to `reviewing`; `interrupt`, `mic closed` to `recovering`; `ar ended` to `not-in-ar`, the take waits.
- `recovering`: `recover`, `undo` to `reviewing`; `discard` to `retake`, or to `choosing` when whose take it was had been taken out of the scene.
- `reviewing`: `keep` to `saving`; `retake` to where `discard` leads; `undo` to `reviewing`, with the other take.
- `saving`: `done` to `kept`; `failed` to `reviewing`.
- `kept`: `next` to `choosing`; `open` to `takes`.
- `takes`: `select`, `delete`, `bring rest`, `undo`, `redo`, `back { pick: true }` to `takes`; `retake` to `retake`; `continue` to `ready`; `choose` to `ready`; `back` to `ready` or `retake`; `export` to `exporting`; `open bin` to `reviewing`.
- `exporting`: `done` to `exported`; `failed` to `takes`. `exported`: `back` to `takes`.
- Every state in AR: `ar ended` to `not-in-ar`. Every other state: `mic opened`, `mic closed` stay.

## Invariants & assumptions

- No step loses a take: one that was recorded is in the scene's list or waits as `draft`. Only a purge or the deletion of the scene removes one.
- A take waits in `reviewing`, `recovering` and `saving`, and may wait in `not-in-ar` and `placing`; nowhere else.
- `recording` begins only with a placed stage, an open microphone and an id that can be stored. `countdown` too needs the microphone: a count that ends in nothing leaves a person acting for a phone that does not record.
- A recording always ends in a take, at least 0.3 s long.
- A microphone that closes ends the recording, and the take waits: what comes after would have no voice. An `interrupt` for the same reason changes nothing more.
- A `done` that comes after AR has ended keeps nothing; the take is offered again. Saving the same take twice must do no harm.
- **A take that goes on from another changes that one only when it is kept.** Until then every tap, failure and end of AR leaves the older one as it was.
- Whether it goes on is asked again at `record`, with the play head as it is by then: moved within the older take it goes on from there, moved out of it, it is an ordinary take. Another try, also of a kept one, goes on from the same take.
- One take can wait. A page that finds several interrupted ones brings the next with `takeRecorded` as soon as the first is decided and the state is `kept`, `choosing`, `takes` or `retake`: after a `discard` before the person sees anything else, or they would be asked for another try and never learn of it. It never puts the others into the scene as `dropped`: the next keep would delete them.

- A purge runs in the order `purgeBegun`, delete the files, `takesPurged` with those that are gone, also when there are none. Without the first a take could come back whose voice is being deleted; without the last none ever could.
- **A take with the text.** `record` of an actor who has a line in the script puts a run in `session.script` and starts at second 0, whatever the play head says: a text is acted from its first line on. The run starts with `countdown end`. Every end of the recording ends the run too, and the take that waits gets its own lines, its rests and its length from it. An own line that was not finished counts with the `voice` that the event brings; `timeout` drops it, so that a take that is too long ends with a whole line.
- When no own line was said, the take is the whole recording without lines, as any other. For an actor without a line there is no `script` in the session at all, and nothing differs from a play without a text.
- The others keep their times until the take is kept (`theater-document.ts`).

## Examples

```ts
const { state, refusal } = stepTheater(s, { type: "record", headS: 4 });
if (refusal !== null) log(`record refused: ${refusal}`);
```

## Tests

- `theater-session-slice.test.ts`
  - Each step from a state that a person can reach; every other event in every state is refused.
  - The steps equal those of the prototype page, which runs in the test.
  - A stage that is moved, a retake that is cut off, what a new take replaces, when a recording may begin, a microphone that closes, AR that ends, interrupted takes one after the other, late answers, the picked take, the take of somebody who was taken out, a take that goes on from another and the rest it cut off, no way back while files are deleted, what the reducer lets in from outside.
- `theater-session-script.test.ts` - a take with the text: where it begins, its run, and that every way it can end keeps the lines that were said and moves nobody.
- `theater-session-slice.property.test.ts` - whatever happens in whatever order: no take is lost, a take waits only where the person is asked, somebody is played wherever a take begins or is decided about, only a decision changes the scene, and the scene can always be read back.
