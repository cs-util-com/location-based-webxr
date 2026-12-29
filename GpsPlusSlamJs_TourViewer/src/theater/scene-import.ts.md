# scene-import.ts

## Purpose

A scene out of a file that `exportScene` wrote: the way back of a copy, and the way to another phone. The file may come from anybody, so nothing in it is believed.

## Public API

- `importScene(file, { files, begin, leftOut }, signal) -> Promise<ImportOutcome>`
  - `begin() -> Promise<string>` - makes the folder and marks it as not whole; gives its name. Called once, and only when the list of the file and its scene look good.
  - `leftOut(where)` - hears of a value of the scene that is not usable, such as a broken pin, and of each figure whose picture is left out, with the reason.
  - Only the store calls it (`importFile`): the folder, its mark and its lock are the store's.
- `ImportOutcome`
  - `{ is: "imported", sceneId, skipped }` - `skipped` parts of it were left out: files, takes that wait and whose files are not in it, and figures without a usable picture, each counted as one.
  - `{ is: "called off" }` - `signal` was aborted. Looked at before each file is unpacked and before each is written, and once more after the last one.
  - `{ is: "refused", because, ... }` with a `Refusal`:
    - `"no scene"` - it is no zip, has no `play.json`, or that is one of another program.
    - `"nothing in it"` - a scene without a kept or an undecided take, without a name, a script and a scene file that was put aside, and with the cast of a new scene or nobody at all. The page offers no copy of such a scene, and its list would not show it.
    - `"missing"` with `what` (`"voice"`, `"movement"`, `"voice and movement"`), `actorName` (as `cleanName` gives it, empty for one without a name) and `takeId` - a kept take is not all there. The first one that is found.
      The way of a figure that was led is not asked for: a take comes in without it or with a part of it, and whoever plays it is told. It does not stand in for the movement of the phone.
    - `"too large"` - more than the limits below.
    - `"too many actors"` - more than a phone could show, see the limits below.
    - `"damaged"` - cut off, changed on its way, a name twice, or a scene, a take or a clip that contradicts itself. A broken clip of the bin is left out instead.
    - `"newer"` - a later version of the page wrote it, or its play is one that this page cannot hold (`OtherVersion` in `play-file.ts`).
    - `"older"` - a version before made it: it has a `scene.json`, files of takes and no `play.json`, or a `play.json` of a lower version.
    - `"disk full"` - there is no room.
    - `"not readable"` - the phone does not give the file.
- Rejects with what the disk says when that is not that it is full. After anything but `imported` the folder has to go.

## Invariants & assumptions

- **The order.** The list, the scene and what the file says of its sizes are looked at before anything is written. Then the log and the scene files that were put aside, the takes, the pictures of figures, and `play.json` last. The pictures come after the takes so that they cannot use up what may be unpacked in all.
- **Only names that the export writes** are taken: `play.json`, `log.json`, `scene-refused-*.json`, `figure-<id>.png`, and `<take>/<file of a take>`, none longer than a disk takes. All others are skipped and counted, never written. A name that leads out of the folder makes the zip reader refuse the whole file. The id of a take may be that of another scene; it is a folder within the new one all the same.
- **`playId` stays that of the file**, so that whoever handed a play over finds it again. Each import is a scene of its own all the same; two on one phone can have the same `playId`.
- **The same readers as from the disk.** The play goes through `playOf`, and a take is read back from the disk with `readTake`. A kept take has to be whole.
- **Takes that nobody has decided about come along and wait there too**, those that the play has as `waiting` where they were put and as they were cropped (`offerOf` in `open-scene.ts`). The export hands them over because no voice may get lost in silence, and the same holds here. One that the play has and whose files are not in the file is counted, and `leftOut` hears of it. One that could not be offered is left out and counted.
- **The bin stays at home.** The export has no voice of it, so a take that was brought back would have none. Its entries go as if they had been purged, and what only they were needed for with them.
- **A picture never keeps a recording out.** One that is missing, damaged, no PNG, too heavy, of too many dots or of another number of pictures than its figure has (`whyNoPicture` in `picture-file.ts`) is not written. Its figure stays in the play and is drawn as an outline; the person hears that a part was left out.
  - Its size in dots is read from its beginning before it is written, and nothing here decodes it.
  - Only those of figures that an actor of the play, a kept take or one that waits needs are looked at, the first `MOST_FIGURES` of them. A picture that no figure of the play has is counted as left out, one that only the bin needed is not.
  - Beside a scene file that was put aside all of them are written that can be one of a figure: that file may say whose they are.
- **`importedFrom`** is the one that the file names, else the new scene's own id: only a file from before the export wrote it has none.
- **Memory.** One file of it is in memory at a time, up to 16 MiB, and the scene. The zip itself is read from where it is, in pieces.
- **Limits**, all of them of the unpacked size as the file says it, and again while it is unpacked:
  - 200 000 names in the file and 32 MiB for their list: `RECORDING_DIRECTORY_LIMITS`, what the framework allows a recording. A take has two files for each second and two more, so these are about 550 takes of three minutes.
  - 1 GiB for the file; all of it at most 20 times the size of the file (64 MiB for a small one) and never more than 2 GiB. These are the defaults of the framework's archive reader.
  - 1 MiB for the file with the play. It bounds a list of about ten thousand takes, which holds a desktop up for about a second.
  - For a take 2 000 files, 8 MiB of movement (with the way of a led figure) and 16 MiB for each slice of its voice; 64 KiB for its beginning and its end. A larger log or scene file that was put aside is skipped.
  - A take of 16 and a half minutes would have the 2 000 files. The longest one that this page records has 362: it ends after three minutes (`LONGEST_TAKE_S`).
  - 48 actors, with those who were taken out and are still needed: each is a figure in the memory of the phone in AR. That is twice `MOST_ACTORS`, for the page does not count somebody who is out and of whom only a take waits, and no copy of its own may be refused.
  - 13 MiB and 1024 x 1024 dots a picture for each of 12 figures.
- Every file is compared with its check sum: a wrong bit in a voice would be a crack that nobody can explain.
- Nothing of the file but the scene's own names comes into a message.

## Example

```ts
const outcome = await store.importFile(file, cancelling.signal);
if (outcome.is === "imported") await store.open(outcome.sceneId, held);
```

## Tests

- `scene-import.test.ts` - everything handed over is there, also a text that waits and lines of whoever was taken out, made speech and movement byte for byte; the page ended, the disk refusing and the person calling it off at every single step; another tab; every refusal; pictures that are missing or no good, only those that are needed, and all of them beside a scene file that was put aside; and files that mean harm: names with a way out, one name twice, a million names, a few bytes that unpack to gigabytes with an honest and with a false size, wrong types anywhere.
- `scene-import.property.test.ts` - a made-up evening with own figures, exported and imported twice, is the same scene with the same takes.
