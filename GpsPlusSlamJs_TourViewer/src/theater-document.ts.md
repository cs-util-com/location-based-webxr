# theater-document.ts

## Purpose

The scene a creator acts out with the phone: its actors, every take of them, which takes are in the scene, and undo and redo. It is a Redux slice without a tour, AR or a page, so any host can load a scene.

## Public API

- `TheaterScene` - `{ version: 1, actors, takes }`, what a scene file holds; `JSON.stringify` of it is the file.
  - An actor is `{ actorId, libraryId, name, base? }`. `libraryId` is `builtin:<name>` for a figure the app draws itself, otherwise an id of the character library.
  - A take is `{ takeId, actorId, startS, lengthS, againId, status, pins? }`, seconds in the scene. `againId` is the take it was made again for, or `null`.
  - A `Pin` is `{ atS, shift, turn, size, nod, roll, lookAt }`: how the figure stands `atS` seconds into its take, as the difference to what was recorded. Metres and radians, `size` as a factor, `lookAt` an actor or `null`. `atS` may lie before the take or after it.
  - An actor's `base` is its first pin, with `takeId`, the take it was set in, and `around`, the point of the ground over which the figure was recorded then. What pins do to a take is in `theater/pins.ts`.
- A take's `status`:
  - `kept` - in the scene.
  - `dropped` - not kept, or asked for from the bin; can be brought back until the next take is kept.
  - `replaced` - a newer take stands in its place.
  - `deleted` - taken out, or dropped before another take was kept, or its keep was undone.
- `parseTheaterScene(value, leftOut?) -> TheaterScene` - a parsed file. Throws an `Error` that says where it is wrong. A broken pin or base is left out instead, and `leftOut(where)` hears of each. So is one more than an hour from its take: no scene is so long, and the way to it would be looked at in ten million steps.
- `NEW_SCENE` - no takes; king, jester and squirrel.
- `SAME_MOMENT_S` - 0.05: two pins of a take that are nearer in time are the same one.
- `SHORTEST_TAKE_S` - 0.3 s: a figure that only blinks could not be tapped.
- `keptTakes(scene)`, `binnedTakes(scene)` (all others), `takesReplacedBy(scene, take)`, `lastDropped(scene, actorId?)`, `freeFrom(scene, actorId, t)`, `hasActor(scene, actorId)` - questions a page asks. None throws.
- `binToOffer(state)` - the binned takes that no step of `past` or `future` names, so that neither an undo nor a redo leads back to them. After a reload these are all of them.
- `isRecordable(state, take) -> boolean` - whether `takeRecorded(take)` would be accepted. Ask before the recording, not after.
- `theaterDocumentReducer`, state `TheaterDocumentState` - `{ scene, draft, past, future }`. `draft` is the take that waits for its decision. `past.at(-1)` is what an undo would take back, `future.at(-1)` what a redo would do: `{ kind: "keep" | "delete" | "pin", actorId, changes, pinned? }`.
- `theaterDocumentActions`:
  - `sceneOpened(scene)` - another scene, without a history. Ignored while a take waits.
  - `takeRecorded(take)` - the take waits as `draft`. An `againId` the scene does not know becomes `null`.
  - `takeKept({ takeId })`, `takeDropped()` - the decision about it.
  - `takeBroughtBack()` - the take dropped last waits again; one that waited goes to the far end of the dropped ones.
  - `binOffered()` - every take of `binToOffer` becomes `dropped`, so that `takeBroughtBack()`, asked again and again, leads through all of them, the last one first.
  - `pinSet({ takeId, pin, around })` - pins the figure at a moment of a kept take, in place of a pin at the same moment. The first pin of an actor becomes its base.
  - `pinRemoved({ takeId, atS })` - also takes the base away, in the take it was set in.
  - `baseSet({ actorId, base | null })` - another base or none, also when its take is gone from the scene.
  - `takeDeleted({ takeId })`, `undone()`, `redone()`.
  - `sceneDeleted()` - begins anew, without the take that waits. The caller has deleted the files.
  - `takesPurged({ takeIds })` - for good. The caller deletes the files first and then dispatches this: a page that ends in between leaves an entry without files, not files that would be offered again.

## Invariants & assumptions

- One actor is in one place at a time: kept takes of an actor never overlap. Two that touch do not overlap.
- A new take replaces no other silently. What it overlaps, and the take it was made again for even without an overlap, becomes `replaced`, and an undo lifts that.
- Only a purge removes a take's entry, but for a scene that is closed or deleted. A purge never takes a kept take or the waiting one.
- An action that is not possible changes nothing and returns the same state object, so a caller can tell. None throws.
- **Every take in the bin has a way back**, also after a reload: an undo or a redo, or `binOffered` and `takeBroughtBack`. A take that a step names is never offered from the bin: the step would not find it while it waits as `draft`.
- Undo and redo are about keep, delete and pins. An undone keep leaves its take `deleted`; the takes that were dropped before it stay `deleted` too.
- After a purge an undo still does what the step did to the other takes. The redo list ends at the first step that names a purged take: such a redo would take a take out and put nothing in its place.
- `draft` is not in the scene, so not in the file. After a crash the take's folder is one that no scene names. No other scene takes its place while it waits.
- What `takeRecorded` accepts can be read back from the scene's file, whatever a crash left in the file it comes from.
- The base belongs to the actor and outlives the take it was set in, also a purge of it. The pins of a take go with the take.
- `pins` is there only when there are any, and `base` only when there is one: a scene without them is the file it always was. A page of an earlier version drops them when it saves.
- The history is not in the file either.
- `takeId` and `actorId` are 1 to 64 letters, digits, `_` or `-`: a take's id is the name of its folder.
- An unknown `libraryId` is no error: the host shows a placeholder. Fields nobody knows are left out.
- `scene` is a new object only when it changed, so a store can compare it to know what to write.

## Example

```ts
dispatch(theaterDocumentActions.sceneOpened(parseTheaterScene(json)));
dispatch(theaterDocumentActions.takeRecorded(take));
takesReplacedBy(state.scene, take); // tell the person before the keep
dispatch(theaterDocumentActions.takeKept({ takeId: take.takeId }));
```

## Tests

- `theater-document.test.ts` - keep, undo, redo, pins and the base, dropped takes, the bin after a reload, purge, each refusal of the file, and that the module reaches nothing but the store and the JSON guards.
- `theater-document.property.test.ts` - over any row of edits: one place at a time and read back equal, no take lost but by a purge or with the scene that is closed or deleted, a way back for every take in the bin, all undos and redos lead back, and the takes shown are those of the prototype's `scene.js`, run in the test.
