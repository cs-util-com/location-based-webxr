# scene-cards.ts

## Purpose

The scenes as the start page has them: what a tap on a scene does, on "New play" and on "Open a file", what the page says while that runs, and what came of it. `scene-keeper.ts` does each of these alone; here they are put together to what a person asks for.

## Public API

- `createSceneCards({ shelf, remove, log, state, dispatch }) -> SceneCards`
  - `open(sceneId)`, `begin()` - go over to that scene, or to an empty one.
  - `openFile(file)` - takes in the scene of a file and goes over to it at once.
  - `callOff()` - ends an `openFile` that runs, until its scene is taken in. Does nothing at any other time.
  - `refresh()` - lists the scenes anew (`page.scenes`).
  - `askToDelete(sceneId)`, `deleteAsked()` - asks whether to delete a scene that another version of this page made, and deletes the one that was asked about (`scene-removal.ts`). Any other scene is not asked about: it can be opened, seen and deleted then.
  - `more(isShown)` - what else can be done with the open scene.
  - `write(name | null)`, `keepName()`, `storeName()` - the name that is being written: as far as it is, done, and stored without an end to the writing.
- None rejects. What went wrong is in `page.reason`, what came of a file in `page.said`.

## Invariants & assumptions

- `begin()` resolves with whether the empty scene is there: `cast-editor.ts` opens its stage then.
- **`page.goingTo` runs from the tap to the end**, over the import and the opening behind it, so that the page can show it at the place that was tapped. While it is set, or while anything else runs, another tap does nothing.
- **After a file its scene is open.** The page says that it is a new one beside the others, or which copy it is of one that was there, and how much of the file was left out. When it is taken in and cannot be opened, the page says that it is there.
- **Nothing is called off that cannot be.** From the moment the scene is on this phone `goingTo.isTaken` is set, and the page offers no way out while it is opened. A call-off that came just before that opens nothing: the page stays where it is and says that the scene is there now.
- **A scene that cannot be opened is deleted only after a question**, and only the one that it named. When that fails the question stays, as long as there is still such a scene, and says why.
- Every reason why a file is refused has its own words (`scene-words.ts`).
- The list is read again after each of them, after anything was deleted, when AR has ended and all of it is written, and when the page is seen again. An older answer does not take the place of a newer one (`scene-keeper.ts`).
- **A name that is being written is kept by whatever is tapped next**, as nobody looks for a button after typing. Only `write(null)` drops it. While something runs a name cannot be stored: it stays in the field then.
- **A name is stored when the page is left**, because a phone may never bring the page back. What the field shows stays, letter by letter, so that who comes back goes on typing; Escape gives back the name from before all of it.

## Example

```ts
input.addEventListener("change", () => void cards.openFile(input.files[0]));
```

## Tests

- `scene-cards.test.ts` - through the page over a disk in memory: a scene of another version that is deleted; going from one to another, a scene that is gone, the list after a deletion and when the page is seen again, the name, a file on the same phone and on another one, one that is refused, called off, or taken in and not opened, and one that goes out, comes in again and is played in AR.
