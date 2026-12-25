# scene-keeper.ts

## Purpose

The scene of the page on its way to and from the disk: which one is open, the takes a page left behind, keeping a take, what is handed over, and what is deleted for good.

## Public API

- `createSceneKeeper(options) -> SceneKeeper`
  - `open()` - the last scene of this phone. Never rejects: the page's state says `open`, `busy` (another tab has it) or `failed` with the reason.
  - `scene()` - throws while no scene is open.
  - `offerNext()` - offers the next take that was left behind, unless one waits already; says whether it did.
  - `saveScene()`, `saveLog()` - write in order and return at once. A write that fails is told as `trouble`.
  - `isWriting()` - the scene, or a take that is kept, is on its way to the disk. The log does not count.
  - `confirm()` - deletes what `page.asking` names: `bin`, `lost` or `scene`. Does nothing without a question.
  - `keep()`, `exportInAr()`, `saveFile(kind)`, `writeAgain()`, `confirm()` - none rejects; each says what came of it in the page's state.

## Invariants & assumptions

- **A take counts as kept only when all of its files and the scene that names it are on the disk.** Until then it waits, and a failure puts it back to waiting, also in the scene that `writeAgain()` writes later.
- A take without any voice is refused by `keep`, whatever the page showed.
- With the take it is stored whether it was acted where the base has put its actor (`isActedAtBase`), judged by where the figure stood as the take began. It is decided once: a base that is set later moves the take or not as decided then.
- Two Keeps can run at once: a slow disk still writes the first take when AR ended, began again and another take is kept.
  - `saveScene()` writes nothing while a Keep runs, whoever asks: the page still asks about that take, and the file may have it as kept already. So the scene file never goes back to one without a take that the page showed as kept.
  - A Keep of which nothing came writes the scene when it ends, and one that went well does when the scene is another one than it wrote, for example without a voice that failed meanwhile.
- Folders in which nobody ever spoke are deleted when a scene opens. What cannot be read but holds something stays until the person says that it goes, and the page says how many there are.
- **What is deleted for good was asked about.** `bin` takes every take that is not in the scene, `lost` the recordings that cannot be read, `scene` everything. Files go before their entries, and the scene is written after them.
  - The question stays open while something of it is still there, so it can be answered again.
  - A take that is gone and left files behind is told as gone, with the words that the rest goes when the page opens the next time.
- After the scene is deleted the page goes on with a new one. **It is called deleted only when the disk said so.** Where that is not known the page opens what is there: the same scene means that it could not be deleted; anything else is told as not certain.
- When a scene opens it reads how long the recording of each kept take is, so that the page can say before AR what is in no file.
- It opens the scene made last and no other, and makes none beside it: no page lists the scenes yet, so an older one would be out of reach.
- The log can be saved also when no scene opens.
- After `open()` the scene can name a take whose files are gone. That is no reason not to open it: `scene().read()` gives `null`, and the take is shown as missing.

## Example

```ts
await keeper.open();
await keeper.keep();
await keeper.saveFile("zip");
```

## Tests

- `theater-director.test.ts` - on the scene's real files over a disk in memory: opening, takes that were left behind, keeping and its failures, the zip's content, the log alone, and what is deleted for good, also when the disk refuses.
