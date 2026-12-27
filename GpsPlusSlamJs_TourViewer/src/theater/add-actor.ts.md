# add-actor.ts

## Purpose

Adds somebody to the play that is open, drawn by a picture of its own: a character that the character maker saved on this device, or a picture file.

## Public API

- `addActor(options, { name, picture | frames }) -> Promise<{ actorId, sure }>`
  - `picture` - a picture with one figure in it. `frames` - the sheet of a saved character, `files(id).frames` of `character-library.ts`.
  - `sure` - how its neck was found (`head-finder.ts.md`). Where that is `guess` somebody should look at it.
  - Rejects with words to show: no letter in the name, a picture that cannot be opened, is too large or in which nobody is, a play with as many figures or characters as it can have, a take that is made or looked at (`mayCast` of `theater-session-slice.ts`), takes that are being deleted, another scene that was opened meanwhile. Rejects as the disk does when it does not take the picture. The play is as it was then.
- `whyNoFigure(theaterState, insteadOf?) -> string | null` - why nobody drawn by a figure of the play's own can be added now, or why the actor `insteadOf` cannot get one; `FULL` - the words for a play that has as much as it can. For whoever asks before a picture is chosen.
- `options` - `{ state, dispatch, scene, changed }`; `scene` gives the scene that is open and throws when there is none, `changed` is called when the play has to be written. `make`, `now` and `random` are for tests.

## Invariants & assumptions

- **The picture is on the disk before the play names it.** A page that ends in between leaves a picture that nothing names, which is deleted when the scene is opened again.
- It is asked before the picture is written whether somebody can be added, and once more after it: a picture for nobody takes room that a recording may need.
- **The play has its own copy.** A character that is deleted or changed in the library changes no play.
- The new actor is as tall as a person (`PERSON_M`), and can be changed (`figureChanged` of `theater-document.ts`).
- Actor and figure begin with one id. They are two things from then on: the actor can be given another figure.
- Adding is one step of the scene's undo.

## Example

```ts
const { record, frames } = await library.files(id);
await addActor(options, { name: record.name, frames });
```

## Tests

- `add-actor.test.ts` - from a picture and out of the library, on the files of a scene: the order of the writes, undo, everything it refuses.
