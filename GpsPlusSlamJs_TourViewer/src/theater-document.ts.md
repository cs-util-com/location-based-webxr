# theater-document.ts

## Purpose

The scene a creator acts out with the phone: its actors, every take of them, which takes are in the scene, and undo and redo. It is a Redux slice without a tour, AR or a page, so any host can load a scene.

## Public API

- `TheaterScene` - `{ name?, importedFrom?, actors, removed?, figures?, takes, parts?, typed? }`, a play as the page works with it: each take together with the one clip of it. The file has another shape, `theater/play-file.ts`.
  - `name` is what a person called it, as `cleanName` gives it. `importedFrom` is there when the scene came from a file: the id of the scene it was made as, also when it went through several files.
  - An actor is `{ actorId, libraryId, name, base?, voice?, movement? }`. `libraryId` is `builtin:<name>` for a figure the app draws itself, `own:<figureId>` for one of the play's own.
  - `figures` are the play's own figures (`theater/own-figure.ts`). Their pictures are files that the host keeps; here is only what is said of them.
  - `removed` are actors that were taken out, each with its `place` in `actors`: an undo or a take in the bin brings them back. Whoever is there only for a take that waits is not counted in it. Their takes are all in the bin.
  - `voice` and `movement` are `Settings`, named numbers and switches for all takes of the actor. What they mean is up to the host (`theater/actor-settings.ts`).
  - `parts` is the script (`theater/play-script.ts`). A line stays when its actor is taken out, who is then kept in `removed`; one of somebody whom the play never knew stays as well.
  - `typed` is what somebody typed as the script and that cannot be used yet.
  - A take is `{ takeId, actorId, startS, lengthS, againId, status, fromS?, pauses?, clipId?, pins?, continuesId?, leftAtS?, joint?, asActed?, isLed?, lines?, pulledAtS? }`. `againId` is the take it was made again for, or `null`.
    - `startS` and `lengthS` are seconds of the scene. `fromS` is the second of its recording with which it begins, 0 unless given, and `pauses` are the rests in it that last another time than they were recorded with. `theater/clip-time.ts` leads from the one time to the other, and nothing else does.
    - `continuesId` is the take of the same actor that it goes on from, and `leftAtS` the second of the recording of that one at which it was left. `joint` leads from where it was recorded to where that one stood (`theater/actor-path.ts`).
    - `asActed` says that it was acted where the actor's base had put the figure: the base does not move it.
    - `isLed` says that its figure was led like a puppet: the take has files with the way of the figure (`theater/take-files.ts`). It is set as the take is recorded and never changes.
    - `lengthS` may be shorter than the recording. That is all a cut is: the files of the take know the whole length, which is called `recordedS` wherever it is known.
    - `lines` says which line of the script was spoken in it, and when.
    - `pulledAtS` - seconds of the recording: before the speech in which one lies somebody made the pause by hand. Tidying up leaves that pause (`theater/pause-tidy.ts`). At most 1000, and none before the one ahead of it; else all are left out.
  - A `Pin` is `{ atS, shift, turn, size, nod, roll, lookAt }`: how the figure stands at the second `atS` of the recording, as the difference to what was recorded. Metres and radians, `size` as a factor, `lookAt` an actor or `null`. `atS` may lie before the take or after it.
  - An actor's `base` is its first pin, with `takeId`, the take it was set in, and `around`, where the figure stood in the recording then. What pins do to a take is in `theater/pins.ts`.
- A take's `status`:
  - `kept` - in the scene.
  - `dropped` - not kept, or asked for from the bin; can be brought back until the next take is kept.
  - `replaced` - a newer take stands in its place.
  - `deleted` - taken out, or dropped before another take was kept, or its keep was undone.
- `parseTheaterScene(value, leftOut?) -> TheaterScene` - the scene in a value from outside. Throws an `Error` that says where it is wrong. So it does for a `fromS`, `pauses` or `clipId` that is broken: what comes after a rest that is left out would play at another second. A broken pin or base, `continuesId`, `leftAtS`, `joint`, `asActed`, `pulledAtS`, `name`, `importedFrom`, `typed` or line of the script is left out instead, and `leftOut(where)` hears of each. So is a figure that is broken or has the id of another: whoever is drawn as it becomes a stand-in. So is a setting that is neither a number nor a switch. So is one more than an hour from its take: no scene is so long, and the way to it would be looked at in ten million steps.
- `cleanName(text) -> string | null` - text from a person or a file as a name: NFC, one line, single spaces, no control or direction characters, at most 40 letters. `null` when nothing is left. Only the first 1000 characters are looked at.
- `cleanActorName(text) -> string | null` - the same for somebody who plays, with a space for each colon: in the text of a play the colon ends the name. A name in a stored play stays as it is.
- `NEW_SCENE` - no takes; king, jester and squirrel.
- `SAME_MOMENT_S` - 0.05: two pins of a take that are nearer in time are the same one.
- `SHORTEST_TAKE_S` - 0.3 s: a figure that only blinks could not be tapped.
- `reachesPast(take, s)` - whether enough of a take is before the scene's second `s` to be cut there: `SHORTEST_TAKE_S`.
- `cutBy(scene, take) -> { takeId, from, to } | null` - how keeping `take` cuts the one it goes on from; `null` when it does not.
- `linksIn(value, takeId, leftOut?)` - `continuesId`, `leftAtS`, `joint` and `asActed` in a value from outside. What is broken is left out, and `leftAtS` too where there is no `continuesId`.
- `keptTakes(scene)`, `binnedTakes(scene)` (all others), `takesReplacedBy(scene, take)`, `actedAfter(scene, take)` (the take it was acted to go on from, in the bin too), `lastDropped(scene, actorId?)`, `freeFrom(scene, actorId, t)`, `hasActor(scene, actorId)`, `isKnownActor(scene, actorId)` (also one that was removed) - questions a page asks. None throws.
- `withoutBin(scene) -> TheaterScene` - `scene` as it is once its bin was emptied. For a scene without a history, too.
- `actorsLeft(state)` - how many more can play.
- `castInUse(scene, waiting?) -> TheaterScene` - `scene` without the removed actors that no take in it, none of `waiting` and no line of the script names, and without the figures that nobody left is drawn as. Only for a scene without a history, like one that is opened or given away: an undo still needs what this leaves out.
- `sceneToStore(state) -> TheaterScene` - the scene as its file has it: an actor who is back only while a take of theirs waits (`guestPlace`) is in `removed`, under the name it had. Whoever writes the scene or gives it away takes this one.
- `fullOf(state) -> "actors" | "figures" | null` - what the play has as many of as it can, so that somebody drawn by a new figure cannot be added. `fullOf(state, actorId)` - the same for another figure for this actor, which takes the place of the one it has: that one counts only when somebody else, or a take in the bin, needs it. `MOST_ACTORS` is 24, with those who were taken out and are still needed: each is a figure in the memory of a phone in AR. It is a guess: no phone was measured. A stored play with more is opened all the same.
- `takesToEdit(state) -> EditedTake[]` - the takes that are seen and heard now, for `lanesOf` (`theater/speech-lanes.ts`): the kept ones and the one that waits, each with `shownS`, how much of it is seen as if that one were kept already.
- `takesBeside(state)` - the kept takes; beside a waiting take with lines of the text, those of the others at the times that they get with it (`theater/script-times.ts`). The same array for the same scene and take. `timesForDraft(state)` are these times, empty for a take without lines.
- `binToOffer(state)` - the binned takes that no step of `past` or `future` names, so that neither an undo nor a redo leads back to them. After a reload these are all of them.
- `isRecordable(state, take) -> boolean` - whether `takeRecorded(take)` would be accepted. Ask before the recording, not after.
- `theaterDocumentReducer`, state `TheaterDocumentState` - `{ scene, draft, past, future }`. `draft` is the take that waits for its decision. `past.at(-1)` is what an undo would take back, `future.at(-1)` what a redo would do: `{ kind: "keep" | "delete" | "pin" | "rest" | "move" | "crop" | "tidy" | "voice" | "movement" | "add" | "remove" | "rename" | "figure" | "height" | "neck" | "text" | "lines", actorId, changes, pinned?, tuned?, cut?, times?, over?, plays?, part?, figure?, words?, typed? }`. `actorId` of a `move` or `crop` is that of the speech, of a `tidy` that of the first speech that comes earlier.
- `theaterDocumentActions`:
  - `sceneOpened(scene)` - another scene, without a history. Ignored while a take waits.
  - `takeRecorded(take)` - the take waits as `draft`. An `againId` the scene does not know becomes `null`, a `continuesId` is left out. One that goes on from another gets its `leftAtS`.
  - `takeKept({ takeId, asActed? })`, `takeDropped()` - the decision about it. One that goes on from a take of the scene is `asActed` when that one is. The new times of the others (`timesForDraft`) are part of the same step; until then the stored scene has the old ones.
  - `restBrought({ takeId, recordedS })` - a cut take goes on again up to the end of its recording, which is `recordedS` long; the scene does not know that length.
  - `takeBroughtBack()` - the take dropped last waits again; one that waited goes to the far end of the dropped ones.
  - `binOffered()` - every take of `binToOffer` becomes `dropped`, so that `takeBroughtBack()`, asked again and again, leads through all of them, the last one first.
  - `pinSet({ takeId, pin, around })` - pins the figure at a moment of a kept take, in place of a pin at the same moment. The first pin of an actor becomes its base, and so does the next one that is set anew once the base was removed. The base keeps its `atS` when it is changed.
  - `pinRemoved({ takeId, atS })` - also takes the base away, in the take it was set in.
  - `baseSet({ actorId, base | null })` - another base or none, also when its take is gone from the scene. Not at a moment where that take has a pin of its own.
  - `settingsSet({ actorId, of: "voice" | "movement", settings | null })` - one step for all of them; `null` or an empty one: none.
  - `settingsWithdrawn({ actorId, of })` - the last such step never was, whatever else was done since: it could not be carried out. No step is made for it.
  - `speechMoved({ speech: { takeId, index }, byS, nearS?, only?, blocks })` - moves a speech by `byS` seconds with all that begins with it or later, in every lane, or with `only: true` in its own one, as far as that goes (`theater/speech-moves.ts`). `blocks` is what is said in the takes: `speeches()` of the scene player.
  - `speechCropped({ speech, end: "start" | "end", byS, blocks })` - moves one end of a speech; nothing else moves.
  - `pausesTidied({ blocks })` - makes every pause short that is too long and that nobody made by hand, in all lanes as one step (`theater/pause-tidy.ts`). Not while a take waits.
  - `takeDeleted({ takeId })`, `undone()`, `redone()`.
  - `castEmptied()` - empties the stage of a play that has those of a new one and nothing else, and forgets what was tried there and undone; `castLeft()` - gives a play in which nobody and nothing is or was those of a new one. Neither is a step. Both change nothing where there is a name, a text or a take of any kind, and `castLeft` nothing either where there is somebody who was taken out, a figure, or a step to undo or redo. **The state does not know every take**: a caller asks `isAllInPlay` of `theater/page-slice.ts` first, for one that waits or cannot be read needs who was taken out.
  - `actorAdded({ actorId, name, libraryId | figure })` - one more actor, the last in the row. `figure` is a new `OwnFigure`, whose picture has to be on the disk by then; `libraryId` names a figure the app draws or one that the play has. Refused for an id that is known, a name of which `cleanActorName` leaves nothing, a figure that is broken or there already, and more than `MOST_ACTORS` actors or `MOST_FIGURES` own figures in use.
  - `actorRemoved({ actorId })` - takes an actor out, and its takes in the scene into the bin. Not while a take waits. The last actor may go too.
  - `actorRenamed({ actorId, name, goesOn? })`, `actorRecast({ actorId, libraryId | figure })` - another name, another figure. The takes stay as they are. With `goesOn` a name is written further that was stored in the middle: it is one step with the last one, when that named the same actor, and none when it is the name from before. A text that waits gets the new name too, and the undo gives it the old one back as far as it was not typed on. The step keeps the text of either side, also when both are equal: two actors may be called the same by then.
  - `figureChanged({ actorId, change: { heightM?, crownTop?, neck?, neckX? } })` - what is said of the own figure of an actor, for all who are drawn as it. The step is a `height` when that changes, else a `neck`.
  - `textSet({ parts, cast?, isLess? })` - another script, or none without a line, as one step of the kind `text` together with the actors in `cast`: one who was taken out comes back to its place, any other is new, drawn as a figure that the app knows or as `none:name`. What was typed is gone with it; the undo leads to the script before, and for one that was taken out, or with `isLess` one that has not all of what was typed, also to that. Refused for a line of an actor that the play does not know, two lines of one id, more than `MOST_LINES` or `MOST_CHARACTERS`, and more than `MOST_ACTORS` actors. No take and no other actor changes.
  - `textTyped(text | null)` - what somebody typed as the script and that cannot be used yet, at most `MOST_TYPED` letters. No step. An undo of an earlier step leaves it.
  - `linesMatched({ takeId, lines })` - a kept take that was improvised says these lines of the text, as one step of the kind `lines`. Ignored for a take that has lines. When it plays stays as it is.
  - `sceneDeleted()` - begins anew, without the take that waits. The caller has deleted the files.
  - `sceneLeft()` - the same for a scene that was closed. The caller has everything of it on the disk; the take that waits is there again when the scene is opened.
  - `sceneNamed(text)` - another name, none when `cleanName` leaves nothing. No step for undo.
  - `takesPurged({ takeIds })` - for good. The caller deletes the files first and then dispatches this: a page that ends in between leaves an entry without files, not files that would be offered again.

## Invariants & assumptions

- One actor is in one place at a time: kept takes of an actor never overlap. Two that touch do not overlap, and up to a millionth of a second counts as that: an end is a sum, and neither is a play refused nor a take replaced for its last digit.
- **A take stays tied to the one it was acted after**, also when it is moved to before that one begins (`actedAfter`). A take without `leftAtS` is tied only to one that begins before it, and none is tied where the takes of a file go on from each other in a ring.
- `leftAtS` stays as it is once a take has it. It is what the new take was acted to go on from; worked out anew it would be another second as soon as either of the two gets another time.
- A new take replaces no other silently. What it overlaps, and the take it was made again for even without an overlap, becomes `replaced`, and an undo lifts that.
- **A take that goes on from another** changes nothing while it waits. Keeping it, in one step of the history:
  - cuts the older one where it begins. When that one was cut earlier in the meantime, it comes back up to there: that is where it was acted to go on from.
  - replaces every later take of the actor. As another try (`againId`) it replaces only the one it is made again for and what the two overlap: what comes after was made to follow, and costs nothing to keep.
  - is kept like any other take when the older one is not in the scene, or when less than `SHORTEST_TAKE_S` of it would be left, which is then replaced whole.
- **A move or a crop is one step, whatever it changes.** While a finger pulls, the page shows what the reducer would make of the action (`preview` of the scene player) and dispatches it once, when the finger lets go.
  - It changes `startS`, `lengthS` and `pauses`, and a move notes itself in `pulledAtS`. Nothing else changes: no recording, no second at which a pin, a joint or a line lies. The history holds these four as they were, so an undo restores them to the last bit.
  - The take that waits moves with the others, also when it is kept or dropped before the undo. Those that wait behind it are not known here and do not (`page.waiting` in `theater/page-slice.ts`). Takes in the bin stay where they are.
  - What the waiting take replaces is held (`draft.over`) from the first move on. Worked out from where the takes lie it would be less as soon as they are moved apart, and the older one be in the scene beside it. A take that is dropped and brought back is asked anew. A host that writes `scene` has to store the take and its `over` too, or it is back at its old second beside takes that were moved.
  - A cut ends the older take at `leftAtS` when a rest in it has become so short that it would say more by then than it had said there. What is between the two is a hole.
  - In the bin a take that only a move names is offered all the same: the step finds it also while it waits.
- **Each change of the actors is one step, and its undo gives the exact play of before**, but for a new figure: the play goes on naming it, for the redo. Nothing is taken out of `removed` and `figures` while there is a history, so what they hold beyond `castInUse` is no error.
- **A take in the bin brings its actor back** while it waits, and `guestPlace` is the place it had while it was removed: a drop takes the actor out again with that one, a keep has it for good, in the same step, whose undo gives it that place again. Where it stands meanwhile is noted nowhere, and whoever else comes or goes then is counted without it: else an earlier removal would be undone into another order. So a take in the scene always has its actor, and one that waits too: an undo or a redo that would take that actor out changes nothing until the take is decided about. In a file they stay out until then (`sceneToStore`): a page that ends decides nothing.
  - **Nobody comes back under a name that somebody else has by now**: they get a number (`theater/actor-names.ts`), and `guestName` is what they were called. A drop gives that name back, a keep has the new one in the same step, and what is stored until then has the old one. The page asks for no name that somebody with a take in the bin has, but a file may hold one.
- An undo gives the exact order of the actors. Whoever comes back with a take, and not in the reverse order of the removals, can stand elsewhere in the row than before: a `place` counts only those who were there when it was noted.
- A scene may have no actor at all. What a removed actor's base and settings are stays with it.
- **A rest never comes back by itself.** Deleting the take that went on leaves the older one cut; an undo of its keep, or `restBrought`, brings the rest back. `restBrought` replaces what overlaps it, and is undone like a keep.
- When the older take is purged, `leftAtS` goes with `continuesId`; `joint` and `asActed` of the one that goes on from it stay.
- Only a purge removes a take's entry, but for a scene that is left or deleted. A purge never takes a kept take or the waiting one.
- An action that is not possible changes nothing and returns the same state object, so a caller can tell. None throws.
- **Every take in the bin has a way back**, also after a reload: an undo or a redo, or `binOffered` and `takeBroughtBack`. A take that a step names is never offered from the bin: the step would not find it while it waits as `draft`.
- Undo and redo are about who plays and as whom, keep, delete, pins, settings, moved and cropped speeches, tidied pauses and a rest that was brought back. An undone keep leaves its take `deleted`; the takes that were dropped before it stay `deleted` too.
- After a purge an undo still does what the step did to the other takes. The redo list ends at the first step that names a purged take: such a redo would take a take out and put nothing in its place.
- `draft` is not in `scene`. A host that writes `scene` alone finds the take's folder after a crash as one that no scene names, without the pins and the cut that a take from the bin has, and without what was moved or cropped while it waited. So the page's file has the take beside the scene, as one that waits (`theater/play-file.ts`). `takeRecorded` takes it back with all of that. `sceneOpened` puts no other scene in its place while it waits.
- What `takeRecorded` accepts can be read back from the scene's file, whatever a crash left in the file it comes from.
- **A take never has two pins at one moment**, the base that was set in it included: only one of them could be seen, and the next change would begin from the other. In a file that has them the base wins, which was set last, and `leftOut` hears of the other.
- The base belongs to the actor and outlives the take it was set in, also a purge of it. The pins of a take go with the take.
- What is optional is there only when there is any: no `fromS` of 0, no empty list.
- The history is not in the file either.
- **No scene is longer than an hour.** A take that says it begins later or is longer is refused, in a scene file as in `takeRecorded`: its way is walked in small steps, and a made-up length would hold the page up for good.
- `takeId` and `actorId` are 1 to 64 letters, digits, `_` or `-`: a take's id is the name of its folder.
- An unknown `libraryId` is no error, nor is one of an own figure that is not there: the host shows a placeholder. Fields nobody knows are left out.
- `scene` is a new object only when it changed, so a store can compare it to know what to write.

## Example

```ts
dispatch(theaterDocumentActions.sceneOpened(parseTheaterScene(json)));
dispatch(theaterDocumentActions.takeRecorded(take));
takesReplacedBy(state.scene, take); // tell the person before the keep
dispatch(theaterDocumentActions.takeKept({ takeId: take.takeId }));
```

## Tests

- `theater-document-script.test.ts` - a take with lines and the new times of the others as one step, what is stored and seen while it waits, and the lines of an improvised take.
- `theater-document-text.test.ts` - the script: each step with its undo, those who come with it, what is refused, whoever is taken out with lines, and what is typed.
- `theater-document.test.ts` - the name, leaving and deleting the scene, keep, undo, redo, pins and the base, the settings of an actor, a take that goes on from another and the rest it cuts off, dropped takes, the bin after a reload, purge, each refusal of the file, moved and cropped speeches with the take that waits, a purge and a rest that is brought back, and that the module reaches nothing but the store, the JSON guards and the modules that say how a clip, a script and a figure are stored, how speeches are moved, when the others speak beside a take with the text, and which name is free. Who plays: each step with its undo, what is refused, nobody at all, a removed actor whose take comes back, also when somebody else has the name by then, and what is in use.
- `theater-document.property.test.ts` - over any row of edits: one place at a time and read back equal, never two pins at one moment, no take lost but by a purge or with the scene that is closed or deleted, nothing that was typed lost but by a text, a way back for every take in the bin, the same play after the undo of what was done to its actors, those actors in the order of the start after all undos, nobody back under a name that somebody has, a play that can be read without what is not in use, all undos and redos lead back, all undos lead to the lengths the takes were recorded with, and the takes shown are those of the prototype's `scene.js`, run in the test.
