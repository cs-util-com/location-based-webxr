# page-slice.ts

## Purpose

What the theater page knows beside the scene and its flow: whether a scene is open, what runs now, what the person has to be told, and which takes can be played.

## Public API

- `pageReducer`, `pageActions`, `PageRootState` (`{ theater, page }`).
- `ownOf(known, takeId) -> T | undefined` - what `takes`, `lengths` or `speeches` says of a take. A take from a file may be called `constructor`; read by a plain index that would find something every object has.
- `isAllInPlay(state)` - whether the play knows of everything in its folder: no take waits, is unreadable or unusable, and no scene file was put aside. While it is false, somebody to whom nothing in the play leads can still be needed.
- `Deletes` - what can be deleted for good: `bin` (takes that are not in the scene), `lost` (recordings that cannot be read), `scene`.
- `GoingTo` - what the page is on its way to: a scene, a new one, or what is in a file.
- `TakeStatus` - what came of reading a take:
  - `reading` - not known yet;
  - `ready` - it can be seen and heard;
  - `mute` - it can be seen, its voice cannot be decoded;
  - `voiceless` - the recorder never gave a sound;
  - `missing` - its files are gone or cannot be read, although the scene names it.

## Invariants & assumptions

- `reason` and `said` belong to the last step and go when the next one begins. `isCutOff` tells a `reason` that ended a take or its count (`cutOff`) from any other (`warned`): only the first says anything of the take that waits. What `warnedLater` says does not replace it: it waits as `untold` and is the `reason` once the next step begins.
- `silent` names the takes for a part of which the microphone gave silence. It is not on the disk.
- `shortWays` names the takes of which some of the way is missing on which their figure was led, as `takeRead` says it (`isWayShort`). It is not on the disk.
- `onFloor` names the first take of a small figure under which no surface was seen. Later ones are not said.
- `lengths` says of each take that was read how long its recording is. It is not known before; `lengthsRead` gives it for takes that nobody has played yet.
- `trouble`, that something is not on the disk, stays until all of it is written.
- `scenes` is `null` until a list has come. `unlisted` says that the last try to have one failed, or that another one runs since. It is apart from `reason`, so that a list that is read beside a step does not hide what came of that step.
- One thing runs at a time (`busy`). Whoever starts one ends it, on every path.
- `mayBeCleared` is told until a button beside it is tapped, and then forgotten.
- Another scene forgets the takes of the last one, not what the phone can do nor the list of its scenes.
- `sceneId` is the scene that is open. `scenes` is the list as it was read last: of the open scene the document says more. `goingTo` lasts from a tap to the end of what it began (`scene-cards.ts`), `busy` only over each part of it.
- `copy` is the last copy that was saved of the open scene (`last-copy.ts`).
- `hasMore` - what else can be done with the open scene is on show. A question takes its place. `nameDraft` is the name while it is written, not cleaned yet.
- `askingId` is the same for a scene of the list that this page cannot open; only one of the two is set. `busy` is `listed` while that one is deleted.
- `speeches` says of each take that was heard what is said in it. Outside of AR no voice is read, and whether words were cropped is asked there.
- `asking` is the question whether to delete something. It stays over the steps in between, such as saving the file, until it is answered or another scene is opened. A new question forgets what the last step said.
- `unusable` names the takes whose files are there and cannot be read. Folders in which nobody ever spoke are not among them. `unread` has those that wait in the play, as they were left there: the mark of the last copy and a file that is handed over need more than their names. Both forget what is deleted for good (`unusableGone`). `refused` counts the scene files that were put aside because they hold no scene.
- `waiting` holds the takes a page left behind that were not offered yet. The one that is offered is the draft of the scene; `undecidedTakes(state)` gives both, in the order in which they are asked about.
  - They do not move with the play: when a speech is moved, only the one that is offered moves along. The others are offered at the second at which they were left, and what they replace is worked out from where the takes lie by then. No recording is lost by that; the person has to move them. **Whoever offers moves and crops must not do so while more takes wait behind the one that is asked about** (`page.waiting` is not empty).

- `selectedId` is the actor whose figure was taken by hand, `pinAsk` what is asked about its pin, `note` what came of the last change to it. Another figure ends the question and the note. Whether anybody is at hand at the moment says `selectedOf` (`pin-view.ts`).
- `hasSurface` - the stage can be put down now. `hasGhosts` - the figures of the scene are seen where it would lie.
- `matchingId` - the actor whose recording is laid beside their lines. Every step of the flow ends that, and every write that begins.
- `isTidying` - the pauses are shown as tidying up would make them, and nothing is changed. Every step of the flow ends it, and so does every write that begins: a preview that came back under the finger would be kept by a touch that meant something else. Readers ask `tidyingOf` (`page-view.ts`).
- `hasSheet` - the sheet of the character at hand is open. It stays open when another figure is taken and closes when none is. Readers ask `sheetOf` (`pin-view.ts`). `isOwnVoice` - the recording is heard while a finger holds. `making` - the actors whose changed voices are being made.
- `mutedIds` - who is silent; `inSheetIds` - who is heard while the sheet is open, set anew when it opens or turns to another character. Readers ask `isMuted` (`mutes.ts`).
- `isLeading` - small figures are led while they are recorded; `leadLeftOut` turns that off for as long as the page is open.
- `voiceWay` - in which way voices are changed. It outlives the scene, and nothing stores it.

## Example

```ts
dispatch(pageActions.begun("zip"));
dispatch(pageActions.ended({ said: "Saved." }));
```

## Tests

- Through its users: `theater-director.test.ts`, `scene-cards.test.ts`, `pin-editor.test.ts`, `page-view.test.ts` and `theater-page.test.ts`.
