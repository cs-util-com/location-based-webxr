# scene-store.ts

## Purpose

The recorded scenes of this device, a folder each, and which of them is opened.

## Public API

- `createTheaterStore({ files, locks, log, persist, onTrouble, now?, random? }) -> TheaterStore`
  - `persist` - asks the browser not to clear the storage, `() => navigator.storage.persist()`.
  - `onTrouble(error | null)` - the first write that fails, to be shown at once; `null` when nothing is missing any more.
- `openLast()` - the scene made last, or a new one where there is none. `openNew()` - an empty one beside the others. Both give a `HeldScene`, or `"busy"` when another tab has it.
- They reject with an `Error` whose message can be shown when the browser has no Web Locks or does not answer, and with the disk's own when it does not give or take a file.
- `HeldScene` - an `OpenScene` (`open-scene.ts`) and `close()`, which lets another tab have it. `close` rejects, and keeps the scene, while something of it is not on the disk.

## Invariants & assumptions

- A scene is open in one tab. Without that a second tab would take a take that runs for one that was cut off, so a browser without Web Locks opens none. The browser lets go of the lock when a page ends.
- A folder's name begins with the time it was made, so that later ones sort last. A new name is after all others also when the clock was set back.
- `scene.json` that is no scene is never written over: it is copied to `scene-refused-<name>.json`, then removed, and logged (`scene put aside`). A new scene begins in the same folder, and its takes, which no scene names now, are offered again; those that had been deleted but not purged are among them.
- `scene.json` that the disk does not give is not that: opening rejects and changes nothing.
- A missing or empty `scene.json` is a new scene: the page ended while it was made.
- A new scene's file is written at once, for it is the one the next page opens. When that fails the folder goes again.
- `persist` is called at the first take of a page, not when it opens: some browsers ask the person then.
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

- `scene-store.test.ts` - a take from its start to its purge, a disk that is full, takes that were cut off, scenes that are none, two tabs, a clock set back.
- `scene-store.property.test.ts` - an evening of takes that are kept, deleted, purged or left, ended at every single write: kept takes are whole, the others come back as far as they were written, purged ones never. Scenes read back equal to the last one saved.
