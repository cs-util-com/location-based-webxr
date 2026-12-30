# theater-director.ts

## Purpose

The theater page without its looks: every step of the flow and what follows from it, on the phone, on the disk and in AR. It holds the store and joins `take-maker.ts`, `pin-editor.ts`, `figure-hand.ts`, `sheet-editor.ts`, `scene-keeper.ts`, `scene-cards.ts`, `scene-player.ts` and `ar-stage.ts`, which do not know each other.

## Public API

- `createTheaterDirector(device, search, colours = PLAIN) -> TheaterDirector` - `search` is the query of the page's address: `voice=raw` leaves the voice as it is, `lead=0` asks for no depth and carries small figures, the other settings are those of `hearing.ts`. `colours` are those of the marks around a figure at hand.
  - `getState()`, `subscribe(heard)`, `onFrame(heard)`.
  - `open()` - the last scene; also to try again.
  - `scenes` - the scenes of this phone: `list`, `open`, `create`, `openFile`, `rename` (`scene-keeper.ts`). Outside of AR, but for the list. `cards` - the same as the start page has them (`scene-cards.ts`). The play head of the next AR is at the start of the scene that is open then.
  - `pictureOf(libraryId, own?) -> Promise<{ src, isOutline }>` - a picture for a card. `own` names the scene whose folder has the picture, which need not be the one that is open. Rejects when no picture can be made; one that is missing gives the outline, and says so.
  - `start(overlay)` - from a tap: microphone, then AR.
  - `act(id)` - a button of the dock. `seek` (with `isHeld` while a finger drags: it plays on only once that is lifted), `select`, `pick`, `toggle`, `playPause`, `mute` - the strip. `hold()` stands still for a finger and says whether it played, and `playAt(s)` plays from exactly there. `speech` - moves and crops speeches (`speech-editor.ts`); an `undo` or `redo` of that is played. While a sheet is open `select` and `pick` do nothing: it stays that of its character. `loudnessOf(takeId)` - what the strip draws.
  - `take` - the count and the thumb, and the taps in the text of a take that is acted with it (`take-maker.ts`).
  - `hand` - figures that are put elsewhere by hand (`pin-editor.ts`). `room` - the fingers that do it in the room (`figure-hand.ts`).
  - `pick(actorId)` takes the figure of that name at hand where the takes are open (`nameTapOf`), else it chooses who plays next.
  - `sheet` - how a character sounds and moves (`sheet-editor.ts`); `act("open sheet")` opens it.
  - `saveZip()`, `saveLog()` - outside of AR. `writeAgain()` - also in AR.
  - `isWriting()` - the scene is on its way to the disk.
  - `ask(what | null)`, `confirm()` - the question whether to delete `bin`, `lost` or `scene` for good, and the answer yes. `ask` is ignored while something runs.
  - `toldClearing()` - the word that the browser may clear the scenes was read.
  - `left()`, `returned()` - the page is hidden, or back; a name that is being written is stored when it is left, and outside of AR the scenes are listed anew when it is back. They are also when AR has ended and all of it is written, and after each answer yes: what can be deleted is offered by what the list says.
  - `broken(where, thrown)` - an error nobody expected, for the log.
- None but `pictureOf` throws or rejects: what goes wrong is in the state, in words, and in the log.

## Invariants & assumptions

- `cast` puts together who plays (`cast-editor.ts`). Its page closes when AR ends: what was acted is told on the start page.
- The flow is decided in `theater-session-slice.ts` alone. An event that leads nowhere is written into the log and changes nothing.
- **The stage of a scene with takes is looked for with the middle of its play on the ring** (`scene-player.ts`, `ar-stage.ts`). It cannot be put down before that is known. A scene without a take, or whose files are all gone, is put down with its own middle at the ring.
- What happens in the text of a play while it is acted is dispatched only when it changes something: every dispatch draws the page.
- The microphone is asked for before AR, so that no question covers the camera's picture. When that took so long that the tap does not count any more, the person taps again.
- **Sound runs in AR only.** The tap that starts AR wakes it, and it stops again when AR ends or does not start.
- **A second take is recorded while the first ones play**, from the play head on. They begin with the count and lead up to the take. Calling off the count stops them and puts the play head back to where the take was meant; anything that ends the take stops them too.
- The surface below a small figure is looked for during the count, and as long as it is led: then over the hand that leads it.
- **Depth is read only from when a small figure is chosen for a take until that is over** (`ready`, `retake`, the count and the take). Nobody else pays for it in warmth.
- A hand on a figure asks for no surface.
- **A take that a page left behind is offered** when nobody acts, one at a time, and in the same moment in which the one before it is discarded. It is not put before a person who has just asked to make a take again.
- **Every step that changes the scene or the take that waits is followed by a write of the play**, but for a Keep, which writes for itself.
- A page that is hidden plays nothing, also not what it was about to begin, and does not go on by itself when it is back.
- Whatever interrupts a take, a hidden page, the end of AR, a lost place, a microphone or recorder that ends, leaves it waiting for a decision.
- **Going on from a take leaves it whole until the new one is kept.** Both change in the one write of the scene that keeps the new one. A disk that is full at any write, or a page that is gone at any moment, leaves the old take as it was, and a new one that was recorded waits as one that goes on from it.
  - A play head up to 0.05 s behind the picked take counts as its end.
  - The rest of a cut take comes back as long as its recording was read.
- **A take is as long as it was recorded, up to the tap on Stop.** Nothing is left out for being silent: a short last word is easily taken for noise, and nobody can act it again.
- A take made nearer to where its actor was put than to where the actor was first recorded is kept as `asActed`, decided once with the Keep.
- A question that is open when AR starts is forgotten: what is recorded since was not asked about.
- **Undo and redo of a pin go to its moment** and take its figure, so that what changed is seen.
- Undo and redo of a setting let the scene play on, so that the difference is heard.
- The file that is saved holds the voices as they were recorded, and the settings beside them.
- Any step of the flow but these and opening the takes lets go of the figure at hand. A change that a hand still holds is dropped by every step.
- The log is written after every step, so that what happened last is there after a crash.
- A state that the browser may clear the recordings is told where a take was kept, together with the export, until one of the two buttons there is tapped. Who touches a figure or the strip instead is told again after the next Keep.

## Example

```ts
const director = createTheaterDirector(theaterDevice(), location.search);
director.subscribe(draw);
await director.open();
```

## Tests

- `theater-director.test.ts` - the flow on the scene's real files, with a fake phone, recorder and sound. Voices are tones, poses are made up.
- `theater-director-lead.test.ts` - in the same way, a squirrel that is led onto a chair: played within 1 mm of where it was led, as a second take and gone on from, put elsewhere by the play, without depth, with a mesh that comes late, a phone that finds its place anew, a room that breaks.
- `theater-director-text.test.ts` - in the same way with the text of a play: a first figure to the end, a second that hears it, undo, a repeated line, the longest take, each way in which a take is cut off, a full disk, a crash.
- `pin-editor.test.ts` - in the same way, everything a hand does to a figure. `figure-hand.test.ts` - whom a finger takes and what it is told.
