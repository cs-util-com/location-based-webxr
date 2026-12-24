# scene-store.ts

## Purpose

The recorded scenes of this device, a folder each, and which of them is opened.

## Public API

- `createTheaterStore({ files, locks, log, persist, onPersisted, onTrouble, now?, random? }) -> TheaterStore`
  - `persist` - asks the browser not to clear the storage, `() => navigator.storage.persist()`.
  - `onPersisted(isKept)` - its answer. `false`, also when it gave none or the browser lacks it: the browser may clear the recordings when it needs the room, and the person should take a copy.
  - `onTrouble(error | null)` - the first write that fails, to be shown at once; `null` when nothing is missing any more.
- `openLast()` - the scene made last, or a new one where there is none. `openNew()` - an empty one beside the others. Both give a `HeldScene`, or `"busy"` when another tab has it.
- They reject with an `Error` whose message can be shown when the browser has no Web Locks or does not answer, and with the disk's own when it does not give or take a file.
- `HeldScene` - an `OpenScene` (`open-scene.ts`) and `close()`, which lets another tab have it. `close` rejects, and keeps the scene, while something of it is not on the disk.
  - `remove() -> Promise<Removal>` - deletes the scene with everything in it. Rejects when it could not begin; the scene is as it was then. Otherwise this `HeldScene` takes nothing more:
    - `"gone"` - nothing of it is left.
    - `"left"` - it is not opened any more; something of it is still on the disk, and goes when a scene is opened the next time.
    - `"unsure"` - the disk did not say whether it counts as deleted. None of its files are gone, and the next `openLast` either opens it or finishes the deletion. What was held only in memory because the disk had not taken it is lost, as the person had asked for its deletion.

## Invariants & assumptions

- A scene is open in one tab. Without that a second tab would take a take that runs for one that was cut off, so a browser without Web Locks opens none. The browser lets go of the lock when a page ends.
- A folder's name begins with the time it was made, so that later ones sort last. A new name is after all others also when the clock was set back.
- `scene.json` that is no scene is never written over: it is copied to `scene-refused-<name>.json`, then removed, and logged (`scene put aside`). A new scene begins in the same folder, and its takes, which no scene names now, are offered again; those that had been deleted but not purged are among them. The zip of the scene holds the copy.
- A broken pin in a scene file does not refuse the file: it is left out, and logged as `value left out`.
  - When the copy cannot be written, opening rejects, nothing of it stays and `scene.json` is as it was.
- `scene.json` that the disk does not give is not that: opening rejects and changes nothing.
- A missing or empty `scene.json` is a new scene: the page ended while it was made.
- A new scene's file is written at once, for it is the one the next page opens. When that fails the folder goes again.
- **A scene is deleted as a whole or not at all.** First a file marks its folder (`scene-deleted`), then the last write is waited for, then the files go, and the mark with the folder at the end. A page that ends in between leaves a marked folder: `openLast` offers nothing of it and deletes the rest.
  - `openLast` finishes every marked folder that no tab has open, also one behind a newer scene.
  - What was seen of a mark counts only while the scene is held, since another tab can delete a scene, or call that off, between the look and the lock. `openLast` looks again once it holds the scene, and starts anew when the scene was deleted meanwhile or its mark is gone.
  - When the newest folder cannot be looked at, `openLast` rejects: an older scene is not opened in its place.
  - The mark needs room for an empty file. When the disk does not take it, nothing is deleted.
  - It is not enough that the write failed: the mark may be there all the same. The deletion is refused only when the folder's list or the mark's removal tells that it is not. When both fail as well, the deletion goes on and may end as `"unsure"`, for what is recorded in a scene with a mark is deleted by the next page. No file is deleted before the list shows the mark, or it could be written after all: so the next page finds the whole scene when the mark never came to be, though the person asked for its deletion, and never a half of it.
- `persist` is called at the first take of a page, not when it opens: some browsers ask the person then. Whatever becomes of the question, the take begins.
- `log.json` of the scene is read when it opens, so the log goes on over pages.

## Example

```ts
const store = createTheaterStore({
  files: await deviceSceneFiles(navigator.storage),
  locks: navigator.locks,
  log: createTheaterLog(new Date(), () => performance.now()),
  persist: () => navigator.storage.persist(),
  onTrouble: showTrouble,
});
const opened = await store.openLast();
if (opened !== "busy")
  dispatch(theaterDocumentActions.sceneOpened(opened.scene));
```

## Tests

- `scene-store.test.ts` - a take from its start to its purge, a disk that is full, takes that were cut off, scenes that are none, two tabs, a clock set back, and the deletion of a scene ended at every single step and refused at every single step, also by a disk that does not tell whether the mark is there or while another tab looks for the last scene.
- `scene-store.property.test.ts` - an evening of takes that are kept, deleted, purged or left, and of a scene file that is spoilt, ended at every single write: kept takes are whole, the others come back as far as they were written, deleted ones are not kept, purged ones never come back, a refused file is never lost. Scenes read back equal to the last one saved.
