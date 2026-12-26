# scene-store.ts

## Purpose

The recorded scenes of this device, a folder each: which of them is opened, how the page goes over to another one, and the list of them.

## Public API

- `createTheaterStore({ files, locks, log, persist, onPersisted, onTrouble, now?, random? }) -> TheaterStore`
  - `persist` - asks the browser not to clear the storage, `() => navigator.storage.persist()`.
  - `onPersisted(isKept)` - its answer. `false`, also when it gave none or the browser lacks it: the browser may clear the recordings when it needs the room, and the person should take a copy.
  - `onTrouble(error | null)` - the first write that fails, to be shown at once; `null` when nothing is missing any more.
- `openLast()` - the scene that was used last, else the one made last, or a new one where there is none.
- `openNew(from?)` - an empty scene beside the others. `from` itself when nothing is in it.
- `open(sceneId, from?)` - that scene. `"gone"`: there is none, or it was deleted. `from` itself when it is that one.
- `list() -> ListedScene[]` - every scene in which there is something, the newest first (`scene-list.ts`). Opens no voice and changes nothing. One that the disk does not give is in it with `isReadable: false`, and rejects nothing.
- `importFile(file, signal?) -> ImportOutcome` - makes a new scene out of a file that was exported, and opens none (`scene-import.ts` has the outcomes and the limits). Rejects with the disk's own error when that is not that it is full, and with a `NoLocks` when the browser has no Web Locks. Whatever is not `imported` leaves nothing behind.
- The three that open give a `HeldScene`, or `"busy"` when another tab has it.
  - `from` is the scene that this page has. All of it is on the disk and it is let go of before the answer. When the answer is a word, or a rejection, the page still has `from`, as it was.
- `open` rejects with a `NewerPlay` (`play-file.ts`) for a scene that a newer page made; its message can be shown.
- They reject with an `Error` whose message can be shown when the browser has no Web Locks or does not answer, and with the disk's own when it does not give or take a file.
  - Without Web Locks the error is a `NoLocks`: trying again does not help.
- `HeldScene` - an `OpenScene` (`open-scene.ts`) and
  - `leave()` - lets another tab have it, and deletes it when nothing is in it. Rejects, and keeps the scene, while something of it is not on the disk. After it every write of this `HeldScene` rejects.
  - `remove() -> Promise<Removal>` - deletes the scene with everything in it. Rejects when it could not begin; the scene is as it was then. Otherwise this `HeldScene` takes nothing more:
    - `"gone"` - nothing of it is left.
    - `"left"` - it is not opened any more; something of it is still on the disk, and goes when a scene is opened the next time.
    - `"unsure"` - the disk did not say whether it counts as deleted. None of its files are gone, and the next `openLast` either opens it or finishes the deletion. What was held only in memory because the disk had not taken it is lost, as the person had asked for its deletion.

## Invariants & assumptions

- A scene is open in one tab. Without that a second tab would take a take that runs for one that was cut off, so a browser without Web Locks opens none. The browser lets go of the lock when a page ends.
- **From one scene to another.** The page has one of the two at every moment, and never both when it answers. In this order: write what is missing of the old one; hold and read the new one; write again what came meanwhile, let go of the old one; note which one was last. A page that ends in between leaves two whole scenes. When a step before the letting go fails, the new one is let go of, and one that was just made is deleted.
- **The scene used last** is named in the file `last-used` beside the folders. It is written when a scene was opened, and only when the next start would choose another one without it: with one scene there is no such file.
  - A note that is missing, spoilt or not readable, or names a scene that is gone, counts for nothing: the newest scene opens.
  - A scene used last that another tab has is `"busy"`, and one that cannot be read rejects. It is not passed over for another one in silence.
  - A note that cannot be written is logged and nothing else: the next start may open another scene.
- **A scene out of a file is offered as a whole or not at all.** Its folder is held and marked before anything is in it, and the mark is what goes last. A page that ends before leaves a marked folder, which the next `openLast` deletes.
  - It does not become the scene used last: when the next start would open it only because it is the newest, the one that it would have opened is noted first.
- **Nothing is in a scene** when `contentOf` (`scene-list.ts`) finds no content in it and it has no folder of a take, whatever that holds. Only such a scene is deleted unasked, when the page leaves it, and only such a one is given back by `openNew`. A changed voice, a base, others who play than in a new scene, a script or a file of a later version is something.
- **The log belongs to the scene that is open.** What was logged while another one was opened goes along to that one; the rest stays with the scene before, which has to be saved before the page leaves it.
- A folder's name begins with the time it was made, so that later ones sort last. A new name is after all others also when the clock was set back.
- **A play of before is taken over when it is opened** (`scene.json`, see `scene-folder.ts`): what it says is written into `play.json`, and from then on that file alone is read and written.
  - `scene.json` stays as it was, byte for byte, as `scene-before.json`, until the whole scene is deleted. `scene.json` itself goes on without its bin, for a page of before that is still open in another tab (`scene-takeover.ts`).
  - A page that ends in between leaves no `play.json` or an empty one, and the next page does it again, with the same outcome. What becomes of `scene.json` is looked at each time the scene is opened, and once more after each change that is written until it is done.
  - When the disk does not take it, the page has the play all the same. That is logged and is no trouble for the person: the next change writes all of it, or is told as any other that cannot be written.
  - A second tab does nothing: it does not get the scene (see above).
  - The next page takes nothing from `scene.json` any more, however old it is by then: not a name that was changed since, nor a take that was purged.
- A file that holds no play is never lost: before anything is written over it, it is copied to `scene-refused-<name>.json`, and logged (`scene put aside`). There is one copy, also when the page ended right after it. The zip of the scene holds it.
  - Where `play.json` is spoilt, or was lost, and there is a `scene.json` of before, that one is the play again, as old as it is, but without its bin (`playInFolder` in `scene-folder.ts`). The takes that it does not name are offered, those of the bin among them. A `play.json` that was lost has an empty copy, so that the person is told of it as of any other.
  - Where there is none a new play begins in the same folder. Its takes, which nothing names now, are offered again; those that had been deleted but not purged are among them.
  - **The same goes for a `play.json` of which a clip outside the bin could not be used** (`lost` in `play-file.ts`): one that is broken, or whose figure is not in the cast. A take without any clip is the same. The next change would write the play without it, and where a take was cut and how it was put is said nowhere else. The play that could be read is used all the same, and is written into `play.json` at once, so that the copy is made and told of once. A broken clip in the bin is only logged.
  - When the copy cannot be written, opening rejects with the disk's own error, nothing of it stays and the file is as it was: nobody has the scene, so nothing can write over it. It opens again once there is room for the copy.
- **A play of a newer page is not touched.** `open` rejects with a `NewerPlay`, `openLast` passes over it to the next scene or makes a new one, and `list` has it with `isReadable: false`. Nothing is written into its folder.
- A broken pin in a file does not refuse it: it is left out, and logged as `value left out`.
- A file that the disk does not give is not that: opening rejects and changes nothing.
- A scene without a file, or with empty ones, is a new one: the page ended while it was made.
- A new scene's file is written at once, for without a note it is the one the next page opens. When that fails the folder goes again.
- **A scene is deleted as a whole or not at all.** First a file marks its folder (`scene-deleted`), then the last write is waited for, then the files go, and the mark with the folder at the end. A page that ends in between leaves a marked folder: `openLast` offers nothing of it and deletes the rest.
  - A folder that is still being written from a file has another mark (`scene-importing`) and is treated the same.
  - `openLast` finishes every marked folder that no tab has open, also one behind a newer scene. `open` and `list` pass over them.
  - What was seen of a mark counts only while the scene is held, since another tab can delete a scene, or call that off, between the look and the lock. `openLast` looks again once it holds the scene, and starts anew when the scene was deleted meanwhile or its mark is gone.
  - When the folder of the scene to open cannot be looked at, `openLast` rejects: another scene is not opened in its place.
  - The mark needs room for an empty file. When the disk does not take it, nothing is deleted.
  - It is not enough that the write failed: the mark may be there all the same. The deletion is refused only when the folder's list or the mark's removal tells that it is not. When both fail as well, the deletion goes on and may end as `"unsure"`, for what is recorded in a scene with a mark is deleted by the next page. No file is deleted before the list shows the mark, or it could be written after all: so the next page finds the whole scene when the mark never came to be, though the person asked for its deletion, and never a half of it.
- `persist` is called at the first take of a page or its first file, not when it opens: some browsers ask the person then. Whatever becomes of the question, the take begins.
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

- `scene-takeover.test.ts` - plays of before: each kind of them taken over with the page ended and the disk refusing at every single step, a full phone, two tabs, later changes, a purge and a deletion after it, spoilt files, and plays of a newer page.
- `scene-store.several.test.ts` - going from one scene to another and to a new one, ended at every single step and refused at every single step; another tab that has it or deletes it; which scene opens at the start; what the log takes along.
- `scene-list.test.ts` - the list.
- `scene-import.test.ts`, `scene-import.property.test.ts` - a scene out of a file.
- `scene-store.test.ts` - a take from its start to its purge, a disk that is full, takes that were cut off, scenes that are none, two tabs, a clock set back, and the deletion of a scene ended at every single step and refused at every single step, also by a disk that does not tell whether the mark is there or while another tab looks for the last scene.
- `scene-store.property.test.ts` - an evening of takes that are kept, deleted, purged or left, and of a scene file that is spoilt, ended at every single write: kept takes are whole, the others come back as far as they were written, deleted ones are not kept, purged ones never come back, a refused file is never lost. Scenes read back equal to the last one saved.
