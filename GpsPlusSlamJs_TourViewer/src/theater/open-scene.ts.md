# open-scene.ts

## Purpose

One scene while a page has it: its takes on their way to the disk, the takes a page left behind, what is read back for playing and handing over, and the purge.

## Public API

`openScene(sceneId, { scene, playId, recorded, waiting? }, tools) -> Promise<OpenScene>` is called by `scene-store.ts`, which also holds the scene against other tabs. An `OpenScene` has:

- `sceneId`, `scene` - as it was read, without the removed actors and the figures that nothing leads back to. The page's store has the current one.
- `playId` - the name of the play, the same through every file. Nothing here changes it.
- `found` - the takes nobody has decided about, to be offered one after the other.
  - First those that the play has as `waiting`, in its order: where they were put and as they were cropped. One whose recording ends sooner than that, because the page ended before all of it was written, ends with its recording. One of which nothing would be left so, or that the document would refuse, is offered as it was recorded.
  - Then those that the play does not know, as they were recorded, the oldest first: a take that goes on from another has to find that one in the scene.
  - One that the play knows and that has no folder is none.
- `unusable` - `{ takeId, reason }` for each folder that cannot be offered.
  - `empty` - no voice in it, or its deletion had begun. **Only these may be deleted without asking the person.**
  - `unreadable` - the disk did not give it this time. It may be a good take.
  - `foreign` - something in it that this page cannot use: a take of a later version, an actor the scene does not have, a voice whose first slice is gone.
- `unread` - those of them that the play has as `waiting`, as they were left. `saveScene` stores them by itself, but for those that a purge has deleted since. Whoever hands the scene over gives them along: the disk may give them by then.
- `refused` - how many scene files held no scene and were put aside.
- `copy` - what was noted of the last copy that was saved (`last-copy.ts`), or `null`. A note that cannot be read is `null`, too, and logged.
- `noteCopy(copy)` - notes that one was saved. Never rejects and is no trouble that the page tells of: a note that cannot be written costs nobody a recording, and the one before stays true.
- `begin(start) -> Promise<LiveTake>` - resolves when the start is on the disk. Only then may the recorder start. Rejects when it cannot be written, and leaves no folder.
- `LiveTake.acted({ stand, clocks, joint? })` - the recorder starts now, and the figure stands there: writes the start anew. Never throws and never waits.
- `LiveTake.add(voice, track)` and `LiveTake.end(recordedS, clocks, track, trackS?) -> number` - never throw and never wait. `end` gives the length of the take in seconds; give that to the document. `trackS` is how far the track had come when `recordedS` was read, all of it unless given. Called again it changes nothing.
- `LiveTake.cancel()` - for a take that nobody acts, as when AR ends while `begin` waits. Deletes its folder and logs it. Resolves also when the disk leaves the folder, which is `empty` then. Rejects once a slice of voice has come. A take that is neither ended nor cancelled keeps the scene from being closed.
- `save(takeId)` - resolves when all of the take is on the disk. A second call joins the one that runs; one for a take that is there is done at once. Closes a take that was cut off. Rejects when a write fails, when the take still runs, when it is being deleted and when there is no such take.
- `read(takeId) -> Promise<StoredTake | null>` - also while it is not on the disk yet. `null`: there is no such take on the disk. That can be true of a kept take too, when something else cleared its files; the caller has to show it as missing.
- `readMovement(takeId)` - the same without its voice, which is not read (`take-files.ts`).
- `saveScene(scene, waiting?)`, `saveLog(text)` - see `scene-writes.ts`. The scene and all takes that wait, `unread` among them, go into `play.json` (`play-file.ts`), with the length of each recording that was read here so far or that the file had.
- `savePicture(figureId, picture)` - resolves when the picture of a figure is on the disk. **Only then may the play name it.** Rejects when the disk does not take it, and leaves nothing then; for a figure that has a picture, which never changes; for an id that is none; and when the scene is closed.
- `readPicture(figureId) -> Promise<Blob | null>` - `null` when there is none. Rejects when the disk does not give it.
- `pictureFiles(figures, isAll?) -> Promise<{ files, lacking }>` - the pictures of these, and with `isAll` every other one of the folder. `lacking` is how many of them are missing or are not given by the disk, which is logged. Rejects only when the folder cannot be listed, and never without `isAll`: a recording must get out of the page whatever became of a drawing.
- `takeFiles(without, lengths?) -> Promise<SceneFile[]>` - every file of every other take, from memory where it is not on the disk, also when the disk takes it meanwhile. Of a take that is only so many seconds long in `lengths`, no slice of voice behind that (`cutFiles` in `take-files.ts`). Only names this code writes: a browser keeps files of its own beside one it writes.
- `refusedScenes() -> Promise<SceneFile[]>` - the scene files that held no scene and were put aside.
- `purge(documentNow, takeIds) -> Promise<{ gone, failed }>` - deletes the files. Never rejects for a file that cannot be deleted; that is logged.
  - `gone` - no takes any more. The caller takes them out of the scene.
  - `failed` - some of their files are still there. One that is in `gone` too cannot be played; any other is as it was. Both can be purged again.
- `flush()` - writes what is missing: the scene first, then the takes, then the log, each whatever became of the one before. Rejects with the first failure, or when a take still runs.
- `over()` - the scene is deleted or closed: every later write rejects, and one that failed before is not told as trouble any more. Resolves when the last write has ended. Never rejects.
- `offerOf({ scene, waiting? }, takeId, stored) -> { offer, facts } | string` - the take of a folder that the scene does not name, as it is offered, or why it is none. The import asks the same.
- `undecidedOf({ scene, waiting? }, folders) -> takeId[]` - which of the folders hold a take nobody has decided about, in the order in which they are offered.
- `takeIn({ scene, waiting? }, takeId, { names, read }) -> { offer, facts } | { reason, detail }` - the same of a whole folder, with `empty` or `foreign` for one that holds no take. **The list and the page that opens a scene both ask here**, so that a tile says what opening the scene makes of it. Rejects when the disk does not give the folder.
- `LOG_FILE`, `REFUSED_FILE`, `SWAP` - the names of the files of a scene, and the end of the name under which a browser writes one.

## Invariants & assumptions

- A take whose folder the scene names is not offered, whatever its state in the scene; that is nothing to log. Every other folder is looked at, and one that cannot be read does not keep the next from being offered.
- Offered is what the document would accept (`isRecordable`). A take it was made again for that the scene does not have is forgotten.
- A take that was cut off stays that until somebody saves it.
- What is `empty` is decided by `takeIn` alone: no file but those this code writes, and either no start or an empty start and no voice. A start that says something this page cannot read keeps its folder, with a voice or without one.
- No take is deleted here but by `purge`, by `cancel` and by a `begin` that failed. The whole scene is deleted by the store, after `over()`.
- **A picture that nobody needs is deleted when the scene is opened, and never later**: an undo of the open page may bring its figure back.
  - Needed is one of an actor of the play, of a take of the play in any state, the bin included, and of a take that waits or was found here (`castInUse` in `theater-document.ts`). `scene` has no other figure, so what the page stores next names no picture that is gone.
  - Nothing is deleted, and `scene` is as the file has it, while a folder is `unreadable` or `foreign` or a scene file was put aside: that may be what names the figure. Such a scene keeps its spare pictures for good.
  - One that cannot be deleted is logged and keeps nothing from opening. The next one who opens the scene tries again.
  - A page that ends between the picture and the play that names it leaves a picture that nobody needs, never a figure without one.
- `purge` leaves the takes of the scene, the one that waits and one that runs, whatever it is asked for. It asks `documentNow` before each take and once more right before the first file goes, so a take that came back meanwhile stays and is written on.
- While a take's own files are being deleted nothing here can bring it back: the caller has to refuse an undo from `purgeBegun` to `takesPurged` (`theater-session-slice.ts`).
- **Order of a purge**: first the files, then the entries in the scene (`takesPurged`, then `saveScene`). A page that ends in between leaves an entry without files. The other way round it would leave files without an entry, and the next page would offer a take that was purged.
- Of the files `take-start.json` goes first: a folder that is only half deleted is no take.
- **Length of a take**: the clock of the sound says it, unless that is no number, is negative or is more than one slice behind the track. A phone call stops that clock and not the phone's movement. Then it is logged (`clock broken`), and the take is as long as its track was when the clock was read.
- **A take is kept without the way of its led figure when the disk refuses only that:** `save` resolves, the failed write was told, and `flush` tries again and rejects while it is missing.
  - One slice is about a second here. Limits from 0.5 to 5 s tell a stopped clock and an ordinary end apart: the two differ by a frame or so at an ordinary end.
  - A clock ahead of the track is fine: the phone can be lost for the end of a take.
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

- `scene-store.pictures.test.ts` - pictures of figures: an evening with own figures ended and refused at every single step, the opening page ended at every single step, and which picture goes when.
- `scene-store.test.ts`, `scene-store.property.test.ts`, `scene-export.test.ts` - through the store, over a disk that can fail, wait and die at each step.
