# theater-session-slice.ts

## Purpose

The flow of recording a scene: in which state the person is, which event leads where, and what each step does to the takes. Flow and takes change in one step, so there is no moment in which a recorded take belongs to neither. The steps are those of the page on which the flow was judged (`public/prototypes/theater-flow-b-timeline`), plus AR that begins and ends.

## Public API

- `stepTheater(state, event) -> { state, refusal }` - pure, never throws.
  - Possible: the new state, `refusal` is `null`.
  - Not possible: the same state object, and `refusal` says why, for the log.
- `theaterStepped(event)` - the same as an action. The page asks `stepTheater` when it wants to log the refusal.
- `theaterReducer` - state `TheaterState`, `{ document, session }`; `document` is that of `../theater-document.ts`. Its actions from outside the flow:
  - `sceneOpened`, `takeRecorded` (an interrupted take that was found) - only before the stage is placed.
  - `takesPurged` - at any time.
  - Every other one is ignored: the scene changes by steps.
- `session`
  - `state` - `not-in-ar`, `placing`, `choosing`, `ready`, `retake`, `countdown`, `recording`, `recovering`, `reviewing`, `saving`, `kept`, `takes`, `exporting`, `exported`.
  - `actorId` - who is played. `againId` - the take that is made again. `pickedId` - the take that was tapped.
  - `headS` - where the play head goes when the state begins, and where the next take starts, seconds in the scene.
  - `takeId` - the take that is being recorded.
  - `stagePlaced`, `micOpen`.
- `FlowEvent` - what the page reports. With more than a name:
  - `choose { actorId, headS }`, `record { headS }` - `headS` is where the play head is.
  - `countdown end { takeId }` - the id of the new take.
  - `stop`, `timeout`, `interrupt`, `ar ended { lengthS }` - how long the recording had run; any number where none runs.
  - `back { pick: true }` - only lets go of the picked take.
  - `done`, `failed { takeId }` - the take that was saved, or `null` for the export.
  - `undo` - brings back a dropped take, or in `choosing` and `takes` takes back the last change.

## Steps

- `not-in-ar`: `enter ar` to `placing`.
- `placing`: `place` to `recovering` when a take waits, else to `takes` when the scene has some, else to `choosing`.
- `choosing`: `choose` to `ready`; `select`, `undo`, `redo` to `takes`; `back` to where the takes were opened, or to `placing` while there is neither a take nor a character.
- `ready` and `retake` (a dropped or an old take of the character is there): `record` to `countdown`; `open` to `takes`; `undo` to `reviewing`.
- `countdown`: `countdown end` to `recording`; `back`, `interrupt` to `ready` or `retake`.
- `recording`: `stop`, `timeout` to `reviewing`; `interrupt` to `recovering`; `ar ended` to `not-in-ar`, the take waits.
- `recovering`: `recover`, `undo` to `reviewing`; `discard` to `retake`.
- `reviewing`: `keep` to `saving`; `retake` to `retake`; `undo` to `reviewing`, with the other take.
- `saving`: `done` to `kept`; `failed` to `reviewing`.
- `kept`: `next` to `choosing`; `open` to `takes`.
- `takes`: `select`, `delete`, `undo`, `redo`, `back { pick: true }` to `takes`; `retake` to `retake`; `choose` to `ready`; `back` to `ready` or `retake`; `export` to `exporting`.
- `exporting`: `done` to `exported`; `failed` to `takes`. `exported`: `back` to `takes`.
- Every state in AR: `ar ended` to `not-in-ar`. Every state: `mic opened`, `mic closed` stay.

## Invariants & assumptions

- No step loses a take: one that was recorded is in the scene's list or waits as `draft`. Only a purge removes one.
- A take waits in `reviewing`, `recovering` and `saving`, and may wait in `not-in-ar` and `placing`; nowhere else.
- `recording` begins only with a placed stage, an open microphone and an id that can be stored.
- A recording always ends in a take, at least 0.3 s long.
- `mic closed` does not end a recording: only the page knows how long it ran. It sends `interrupt` as well.
- A `done` that comes after AR has ended keeps nothing; the take is offered again. Saving the same take twice must do no harm.
- One take can wait. A page that finds several interrupted ones brings the next with `takeRecorded` when the first is decided and the stage is not placed.

## Examples

```ts
const { state, refusal } = stepTheater(s, { type: "record", headS: 4 });
if (refusal !== null) log(`record refused: ${refusal}`);
```

## Tests

- `theater-session-slice.test.ts`
  - Each step from a state that a person can reach; every other event in every state is refused.
  - The steps equal those of the prototype page, which runs in the test.
  - A retake that is cut off, what a new take replaces, when a recording may begin, AR that ends, late answers, the picked take, what the reducer lets in from outside.
- `theater-session-slice.property.test.ts` - whatever happens in whatever order: no take is lost, a take waits only where the person is asked, only a decision changes the scene, and the scene can always be read back.
