# scene-export.ts

## Purpose

What a person takes away of a scene: the takes they kept or have not decided about in one zip, or the log alone.

## Public API

- `exportScene(opened, scene, log, now, { unusable?, waiting? }) -> Promise<{ name, blob, notWhole, unreadable, pictureless }>` - `play.json`, `log.json`, a folder for each take that is in it, the pictures of own figures, and the `scene-refused-*.json` that were put aside. `scene` and `log` are given as they are now, so an unsaved change is in it. `waiting` are the takes nobody has decided about, as they are now, with those that could not be read when the scene was opened (`unread` of the open scene). Rejects when a file cannot be read, but for a picture.
  - `notWhole` - whose kept takes are not whole in the zip, each name once and as `cleanName` gives it. `importScene` refuses such a file; it is made all the same, for the other takes are worth having. The caller has to say so.
  - `unreadable` - how many of `waiting` and of `unusable`, the takes that this page cannot read, `importScene` would not take out of the zip (`offerOf`), each counted once. One that the disk only did not give when the scene was opened can be fine in it.
  - `pictureless` - how many figures have no picture in the zip that should have one, for it is missing here or the disk does not give it. The zip can be opened, and is no whole copy.
- `exportLog(sceneId, log, now) -> { name, blob }` - the log's text as a file.
- Neither writes to the device or asks where to save.

## Invariants & assumptions

- **Takes that somebody decided against, `dropped`, `replaced` or `deleted`, have no files in the zip**: nobody expects their voice in a file that they hand on. Their entries in `play.json` stay; they hold times, no sound and no movement.
- Kept takes are in it and those the scene does not name: takes nobody has decided about, and folders that cannot be read as a take. So are takes the disk did not take.
  - One that is in `waiting` is in `play.json` where it was put and as it was cropped, and is offered so by whoever opens the zip. Its recording is in the zip as a whole, also behind a crop: it can still be decided otherwise. One that is not given is offered there as it was recorded.
- **The picture of an own figure is in it when an actor of the play, a kept take or one that waits needs it.** One that only takes in the bin need is not, and neither the play nor a picture tells of an actor that only an undo would bring back.
  - While there are takes that this page cannot read (`unusable`) all figures and removed actors stay in, for one of them may be what such a take needs.
  - A picture that is missing or cannot be read keeps nothing from leaving the page: its figure is drawn as an outline there as it is here. It is counted (`pictureless`).
  - **Beside a scene file that was put aside every picture of the folder is in it**: that file may be all that says whose they are.
- **Of a kept take that was cut, the slices of voice behind the cut are not in it**, and its `take.json` says so: whoever opens the zip has a whole, shorter take and no rest to bring back. Up to one second behind the cut stays, the slice in which it lies. The movement stays whole.
- A take whose figure was led is whole without some of its way: that goes out as far as it is there, and `importScene` takes it.
  - **The voice before the beginning of a clip (`fromS`) is not removed yet.** A take whose beginning is cut off would still have it in the zip, and nobody is told. No page can cut off a beginning today, so only a `play.json` that was made elsewhere has such a clip. Whatever adds that to a page has to remove this voice here, as the voice behind a cut is, and count it in the notice that says what of the takes is not in the file.
  - **A cropped word is still in the zip**, unless it lies behind the end of its clip: whoever opens it can crop the word back, and nobody is told. A page that lets a person crop has to say so before the file is handed on.
- A kept take may go on from one that is not in the scene any more. That one is not in the zip, so there the figure begins where the actor's base puts it.
- `play.json` has the `playId` of the scene, and names the scene that it was first made as (`importedFrom`): this one, or the one that this one names. So the copies of a scene can be told to be copies, also a copy of a copy.
- Whether a take is whole is read from what goes into the zip, by the reader that the import has too, and not from the disk: a slice that is missing behind a cut is not missed. The limits of the import are not looked at.
- A take that is on its way to the disk is in it as a whole: what is not written is asked for before the disk's list of files.
- All other files are those on the disk, byte for byte, and only those this code writes: no swap file of a browser.
- Names: `YYYY-MM-DD-HHMM-theater-<4>.zip` and `...-theater-log-<4>.json`, the four the end of the scene's name.
- The zip holds a person's voice and movement. The log does not.

## Example

```ts
const { name, blob } = await exportScene(opened, scene, log.text(), new Date());
```

## Tests

- `edited-plays.test.ts` - a play with a crop on another phone, where it can be cropped back.
- `scene-export.test.ts` - which pictures are in it; the zip read back and compared with the disk, takes that were decided against, takes that were cut, files that are not ours, a scene file that was put aside, a full disk, a disk that takes a file meanwhile, kept takes that are not whole and what the import says to them, a file that cannot be read, and the log alone without a byte of a voice.
