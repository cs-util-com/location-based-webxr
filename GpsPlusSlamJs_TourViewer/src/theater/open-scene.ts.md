# open-scene.ts

## Purpose

One scene while a page has it: its takes on their way to the disk, the takes a page left behind, what is read back for playing and handing over, and the purge.

## Public API

`openScene(sceneId, scene, tools) -> Promise<OpenScene>` is called by `scene-store.ts`, which also holds the scene against other tabs. An `OpenScene` has:

- `sceneId`, `scene` - as it was read. The page's store has the current one.
- `found` - takes the scene does not name, the newest first, to be offered one after the other. `unusable` - folders that cannot be offered.
- `begin(start) -> Promise<LiveTake>` - resolves when the start is on the disk. Only then may the recorder start. Rejects when it cannot be written, and leaves no folder.
- `LiveTake.add(voice, track)` and `LiveTake.end(lengthS, clocks, track) -> number` - never throw and never wait. `end` gives the length of the take in seconds; give that to the document. Called again it changes nothing.
- `save(takeId)` - resolves when all of the take is on the disk. A second call joins the one that runs; one for a take that is there is done at once. Closes a take that was cut off. Rejects when a write fails, when the take still runs and when there is no such take.
- `read(takeId) -> Promise<StoredTake | null>` - also while it is not on the disk yet.
- `saveScene(scene)`, `saveLog(text)` - see `scene-writes.ts`.
- `takeFiles(without) -> Promise<SceneFile[]>` - every file of every other take, from memory where it is not on the disk.
- `purge(document, takeIds) -> Promise<string[]>` - deletes the files and gives the ids of those that are gone. Rejects when a file cannot be deleted; those gone before it are gone.
- `flush()` - rejects while something is not on the disk or a take still runs.

## Invariants & assumptions

- A take whose folder the scene names is not offered, whatever its state in the scene; that is nothing to log. Every other folder is looked at, and one that cannot be read does not keep the next from being offered.
- Offered is what the document would accept (`isRecordable`). A take it was made again for that the scene does not have is forgotten.
- A take that was cut off stays that until somebody saves it.
- Nothing is deleted but by `purge` and by a `begin` that failed.
- `purge` leaves the takes of the scene, the one that waits and one that runs, whatever it is asked for.
- **Order of a purge**: first the files, then the entries in the scene (`takesPurged`, then `saveScene`). A page that ends in between leaves an entry without files. The other way round it would leave files without an entry, and the next page would offer a take that was purged.
- Of the files `take-start.json` goes first: a folder that is only half deleted is no take.
- A length that is no number or negative is logged (`clock broken`), and the take is as long as its track.
- A failed write does not end a take: it goes on in memory, and the next slice or `save` writes what is missing. The page hears of it through the store's `onTrouble`.

## Example

```ts
const live = await opened.begin(start);
recorder.start(1000);
// ... live.add(slice, track) for each slice
const lengthS = live.end(seconds, clocks, track);
dispatch(theaterDocumentActions.takeRecorded({ ...take, lengthS }));
await opened.save(live.takeId);
await opened.saveScene(document.scene);
```

## Tests

- `scene-store.test.ts`, `scene-store.property.test.ts`, `scene-export.test.ts` - through the store, over a disk that can fail, wait and die at each step.
