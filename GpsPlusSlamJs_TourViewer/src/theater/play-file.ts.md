# play-file.ts

## Purpose

A play as it is stored: `play.json`. A **take** is a recording and what belongs to its own seconds; a **clip** says which part of a take plays, and when. The page works with a `TheaterScene` (`theater-document.ts`), in which each take has its one clip.

## Public API

- `playIn(value, leftOut, isStrict = false) -> { scene, playId, recorded, waiting, lost }` - the play in a parsed file. `lost` says why takes that are not in the bin were left out, for a clip that is broken or that is not there, and which words of the script or of a take and which own figures were: once the scene is stored they are gone from the file, so whoever does that keeps a copy first. It is empty for every file that `playText` wrote. `isStrict` is for a file from elsewhere (see below). Throws an `Error` that says why it is none, and an `OtherVersion` for one that this page cannot hold. `playId` is `null` where the file has none that can be used.
  - `waiting` - the takes that wait for a decision, in the order in which they are offered. None of them is in `scene`.
- `playText(scene, { playId, recorded, waiting? }) -> string` - the text of the file. **A take that waits and is not given is not in it**, and its place and its crop are gone.
- `OtherVersion` - an `Error` whose message can be shown, for a play of another version of this page; `is` says which, `newer` or `older`. Its file must neither be put aside nor written over.
- `NO_FIGURE` - what the scene has as the `libraryId` of a figure that is only a name. No library knows it, so the page draws a stand-in. In the file such a figure has no `libraryId`.

## The file

- `version: 2 | 3 | 4 | 5 | 6`, `playId`, `name?`, `importedFrom?`
- `cast: [{ actorId, libraryId?, name, base?, voice?, movement? }]`
- `removed?: [{ ..., place }]` - actors that were taken out, as in `cast`, and where they come back.
- `figures?: [{ figureId, heightM, crownTop, neck, neckX?, hasMouths?, hasBack? }]` - the play's own (`own-figure.ts`). The picture of each is the file `figure-<figureId>.png` beside `play.json`.
- `takes: [{ takeId, actorId, recordedS?, againId, continuesId?, leftAtS?, joint?, asActed?, pins?, lines? }]`, all seconds are of the recording.
  - `recordedS` - how long the recording is; missing while nobody has read it. It is never worked out from a clip, which can be shorter.
  - `leftAtS` - the second of the take `continuesId` at which that one was left.
  - `lines: [{ lineId, fromS, toS, words, by }]` - what was spoken of the script; `by` is `voice`, `tap` or `hand`.
  - The files of a take are not listed: they lie in the folder of its `takeId`.
- `clips: [{ clipId, takeId, fromS, toS, startS, status, pauses?, over? }]`
  - `fromS` and `toS` are seconds of the recording, `startS` is one of the scene. `status` is `kept`, `waiting`, or for one in the bin `dropped`, `replaced` or `deleted`.
  - `waiting` - nobody has decided about the take: it is not in the scene and not in the bin, and whoever opens the play is asked about it.
  - `over` - of a clip that waits, once something was moved: the takes it replaces when it is kept. An empty list says that there are none; without a list that follows from where the takes lie.
  - `pauses: [{ fromS, toS, lengthS }]` - rests of the recording that last `lengthS` in the scene, in their order, none over another (`clip-time.ts`).
- `parts?: [{ lines: [{ id, actorId, text, to?, note?, pauseS? }] }]` - the script (`play-script.ts`).
- `typed?` - what somebody typed as the script and that cannot be used yet.

## Invariants & assumptions

- The rules of a scene are those of `parseTheaterScene`: what it refuses is refused here, and what it leaves out is left out here.
- **A clip is right or it is left out.** One with a second or a rest that is broken would play something else, at another time. The same goes for a clip without its take, with a take that is broken, or with the name of another. `leftOut` hears of it, all the others play, and the recording is offered again like any that no scene names.
  - The bin is `dropped`, `replaced` and `deleted`. A clip with any other `status` counts as one that somebody would miss, so one that waits does.
  - Of a clip that waits a broken `over` is left out alone.
  - A clip of a figure that the cast does not have is broken, too: with an empty cast all of them are.
  - A file from elsewhere (`isStrict`) is refused for it: nobody there could offer the take again. One in the bin is left out there too, since nobody would miss it.
  - Two takes with one name, two clips of one actor at a time, and a broken figure refuse the file: which of them is right cannot be told.
- A take that no clip plays is left out, and `leftOut` hears of it. Its folder is offered then like any other that no scene names, so its recording is not lost. Its pins and its spoken lines are said nowhere else, so it is among the `lost`. This page writes no such file: a take and its clip come and go together, also when the take is purged.
- **This page reads version 2 to 6.** They differ only in what may be in them, and it writes the lowest one that says all: 6 where a take has `isLed`, in the scene, in the bin or waiting, else 5 where a figure has `hasBack`, also while a text waits, else 4 while `typed` is there, else 3 with `figures` or `removed`, else 2. The format may change with each version of the page, and nothing here turns one into another.
  - A page that knows only lower versions refuses a play of a higher one as newer and leaves it as it is. It would store it without the figures, and then without the takes of a removed actor, or without the text that waits, which is nowhere else. Without `hasBack` the picture file has one picture more than the play says, and is taken for none. Every other play it opens: a tab of before, or a site that goes back to the version of before, loses none of them.
  - A play goes back to a lower version once the text is used or taken out, nobody in it has a back, or no take in it was led.
- **A take in two clips is a valid play that this version of the page cannot hold.** It throws an `OtherVersion` that is `newer`, as a higher `version` does: read as one clip it would lose the other when it is stored.
- A clip without rests that begins with its recording comes back to the last bit. With rests or a later begin `toS` is worked out, and the length can be another one in its last digit, the same each time it is stored.

## Example

```ts
const { scene, playId, ...facts } = playIn(JSON.parse(text), log);
await write(playText(scene, { playId: playId ?? sceneId, ...facts }));
```

## Tests

- `play-file.test.ts` - a whole play there and back, takes that wait, any row of takes to the last bit, rests stored twenty times, what is refused, which clips are left out and when they refuse the file, what is one of another version, what else is left out, own figures, their backs, removed actors and a text that waits there and back, each with its version, and a play without them read with any version.
- `edited-plays.test.ts` - plays with moved and cropped speeches, stored and read again and again; the same through the disk, a page that dies, a full disk, another phone, the bin and a take that goes on from another, with every recording the same byte for byte.
- `scene-refused.test.ts`, `scene-import.test.ts` - through the store.
