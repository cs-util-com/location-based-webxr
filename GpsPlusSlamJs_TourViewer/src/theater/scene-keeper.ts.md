# scene-keeper.ts

## Purpose

The scene of the page on its way to and from the disk: which one is open, going over to another one, the takes a page left behind, keeping a take, what is handed over, and what is deleted for good.

## Public API

- `createSceneKeeper(options) -> SceneKeeper`
  - `open()` - the last scene of this phone. Never rejects: the page's state says `open`, `busy` (another tab has it) or `failed` with the reason.
  - `scenes` - a `SceneShelf`, the scenes of this phone. None of it rejects.
    - `list() -> ListedScene[] | null` - those in which there is something (`scene-list.ts`); `null` when they cannot be read, which `page.unlisted` says until a list comes. The page's state has the last list (`page.scenes`). Also in AR.
    - `open(sceneId) -> boolean`, `create() -> boolean` - go over to that scene, or to an empty one. They give whether the page has it now. If not, the scene before is open as it was, and the reason is in the page's state: open in another tab, not there any more, of another version of the page, no room, or not readable.
    - `openFile(file, signal?) -> ImportOutcome | null` - makes a new scene out of a file and opens none (`scene-import.ts` has the outcomes). The caller says what came of it. `null`: nothing was begun, or the disk failed, and then the reason is in the page's state.
    - `rename(text)` - names the scene that is open, by the rules of `cleanName`; a text of which nothing is left takes the name away. Gives whether it could.
  - `scene()` - throws while no scene is open.
  - `readPicture(sceneId, figureId)` - as the store has it (`scene-store.ts`), also while no scene is open.
  - `offerNext()` - offers the next take that was left behind, unless one waits already; says whether it did.
  - `saveScene()`, `saveLog()` - write in order and return at once. A write that fails is told as `trouble`.
  - `isWriting()` - the scene, or a take that is kept, is on its way to the disk. The log does not count. `written()` resolves when nothing of the scene is under way any more; never rejects.
  - `confirm()` - deletes what `page.asking` names: `bin`, `lost` or `scene`. Does nothing without a question.
  - `keep()`, `exportInAr()`, `saveFile(kind)`, `writeAgain()`, `confirm()` - none rejects; each says what came of it in the page's state.

## Invariants & assumptions

- A scene on the disk in which nobody plays and nothing is begins with those of a new one (`castLeft` of `theater-document.ts`). Only when no take waits, is unreadable or unusable: it needs its actor, who may have been taken out.
- **A take counts as kept only when all of its files and the scene that names it are on the disk.** Until then it waits, and a failure puts it back to waiting, also in the scene that `writeAgain()` writes later.
- A take without any voice is refused by `keep`, whatever the page showed.
- With the take it is stored whether it was acted where the base has put its actor (`isActedAtBase`), judged by where the figure stood as the take began. It is decided once: a base that is set later moves the take or not as decided then.
- Two Keeps can run at once: a slow disk still writes the first take when AR ended, began again and another take is kept.
  - `saveScene()` writes nothing while a Keep runs, whoever asks: the page still asks about that take, and the file may have it as kept already. So the scene file never goes back to one without a take that the page showed as kept.
  - A Keep of which nothing came writes the scene when it ends, and one that went well does when the scene is another one than it wrote, for example without a voice that failed meanwhile.
- **To another scene only outside of AR and while nothing else runs.** Asked at another time, or while the first scene opens, `open`, `create`, `openFile` and `rename` do nothing. While one of the first three runs, `page.busy` is `scenes`, so AR does not start.
- **What belongs to one scene stays with it.** The history, the take that waits, the lengths of the takes and what was said are forgotten in the moment in which the other scene is there, and not when it cannot be had. A take that waited is offered again when its scene is opened again.
  - Before the page turns, it waits for the last slice of the recorder, for a Keep that still runs, and for folders that are being cleared away. Each of them would write into a scene that the page does not have any more.
  - A file that is handed over from AR and ends later is not named in another scene.
  - `open()` does nothing while the page is on its way to a scene: it would find the lock that this page has itself.
- **Every take that waits is in the scene's file as one that waits**, where it was put and as it was cropped, and with what it replaces: the one that is asked about and those behind it (`undecidedTakes` in `page-slice.ts`). Every write of the scene has all of them. So a page that ends, or that turns to another scene, asks again about what was seen.
  - Whoever moves or crops something calls `saveScene()` afterwards, also when only the take that waits has changed.
  - A take that was brought back out of the bin waits like any other: the next page asks about it, and it is in the bin again once it is discarded.
  - Whom only such a take brought back is out in the file, and in one that is handed over, until it is kept (`sceneToStore`).
  - A take that waits goes into the bin without having been rejected when another one is brought back while it waits: it changes places with that one, and can be brought back like any other there.
  - One that was recorded and that no write of the scene has yet is found by its files.
  - One whose files could not be read when the scene was opened stays in the file, too (`open-scene.ts`), until the person has it deleted. A zip has it with what was done to it, for it may be readable by then. If it is not, the zip is no copy, and the words after its name say so.
  - A bin that is emptied meanwhile leaves these takes, their files and their entries.
  - A file that is handed over has them so, too. Their recordings go along whole, also behind a crop.
- **A file is called saved with what is wrong with it.** When a kept take is not whole in it, `importScene` refuses the file. It is written all the same, for its other takes are worth having, and the page says whose take it is and that the file cannot be opened again: in the words after the name of the file, in AR in their place. The same words say how many recordings that wait, or that could not be read here, could not be opened from the file, and how many figures have no picture in it.
  - A file that is asked for right after AR has ended waits for the last slice of the recorder.
- **A copy is noted when its file has left the page and everything in it can be opened again** (`last-copy.ts`): `page.copy` says when that was, and by its mark whether the scene is still the same. The mark is that of the scene as it went into the file. A note that the disk refuses costs only that the next page does not know of the copy.
- A browser without Web Locks is told that it cannot do it, not to try again.
- Folders in which nobody ever spoke are deleted when a scene opens. What cannot be read but holds something stays until the person says that it goes, and the page says how many there are.
- **What is deleted for good was asked about.** `bin` takes every take that is not in the scene, `lost` the recordings that cannot be read, `scene` everything. Files go before their entries, and the scene is written after them.
  - The question stays open while something of it is still there, so it can be answered again.
  - A take that is gone and left files behind is told as gone, with the words that the rest goes when the page opens the next time.
- After the scene is deleted the page opens what a start would open: the scene that was used last or else the newest of those that are left, and a new one only where there is none. **It is called deleted only when the disk said so.** Where that is not known the page opens what is there: the same scene means that it could not be deleted; anything else is told as not certain.
- When a scene opens it reads how long the recording of each kept take is, so that the page can say before AR what is in no file.
- `open()` opens the scene that was used last (`scene-store.ts`).
- The log can be saved also when no scene opens.
- After `open()` the scene can name a take whose files are gone. That is no reason not to open it: `scene().read()` gives `null`, and the take is shown as missing.

## Example

```ts
await keeper.open();
await keeper.keep();
await keeper.saveFile("zip");
```

## Tests

- `scene-keeper.test.ts` - through the page, over a disk in memory: from one scene to another and back, what waits, a take from the bin with the page ended at every change of the disk until it is kept or deleted, one of somebody who was taken out, what still runs, what is asked at the wrong time, a browser without Web Locks, a file whose take is not whole, a scene that cannot be had, a full disk, the list, the name, a scene out of a file that has the same takes as the one that is open, and the note of the last copy.
- `edited-plays.test.ts` - a take that waits and was moved and cropped, with the page ended at every change of the disk while that is stored, with the edits undone, while it cannot be read, in a file that is handed over then, and deleted without having been read.
- `theater-director.test.ts` - on the scene's real files over a disk in memory: opening, takes that were left behind, keeping and its failures, the zip's content, the log alone, and what is deleted for good, also when the disk refuses.
