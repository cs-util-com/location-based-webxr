# start-view.ts

## Purpose

What the page says and offers before and after AR: the open scene as a card with one main thing to do, the others as tiles, and what can be done beside that. Words and buttons are values, so each state is tested without a page.

## Public API

- `startView(state, nowMs?) -> StartView` - never throws. `nowMs` is the time of day, for "Today".
  - `card.is` - `welcome` (nothing yet and no other scene), `scene`, `opening`, `file` (what is in a file is on its way), `stuck` (no scene could be opened; the card says why).
  - `card.play`, `others[].play` - who stands there and when each plays; `null` when nobody does. A part has `tall`, how tall its picture is as a part of the stage's height, and `own` for one that this page does not paint: its scene, its name and what the play says of it.
  - `card.copy` - whether a copy exists and is up to date, and the button that saves one; `null` when a copy would hold nothing.
  - `start`, `does` - the main button: AR, or another try at opening.
  - `hint` - what to think of before AR: headphones, once somebody plays along.
  - `others`, `begin`, `openFile`, `callOff` - the tiles, a new scene, a file, and the end of taking one in.
  - `unlisted` - the scenes of this phone cannot be read, with the button that tries again. `null` where the main button does.
  - `more` - open behind the dots: the name; with it `zipNote`, `cropNote`, `deletes` and `log`.
  - `others[].deletes` - what the button is called that deletes a scene of another version; `null` for any other scene.
  - `question` - the open question before something is deleted for good.
  - `text`, `isBad`, `isSaid` - what is said, and whether the last step said it. If not, it only says how things are, which the card shows.
  - `wantsLog` - the log is offered beside what is said: something failed, or a scene is being opened, which may never end.

## Invariants & assumptions

- **One place for each action.** A copy is saved on the card; the question offers one of its own only while there is none that is up to date.
- The scene that was tapped is the card at once, as "Opening", and the one that is left stands among the others. When it could not be opened the page says why and goes back to the one before.
- **The first visit is greeted only when a list says that nothing is there.** Until it has come the card says that a scene is being opened. A list that cannot be read says so where the tiles would be, and the empty scene that is open is shown as one: who has scenes must not be told that there are none.
- No second new scene is offered while the open one was never touched: no take in any state, no name, no settings, no script, and the same who play as in a new one. One with any of it stays in the list, so there has to be a way from it to an empty one.
- **A question names everything that goes**, counted, before it goes. The file is offered first where it holds any of it. The takes in the bin are in no file: the question says so when it offers one, and when the bin is what goes. It also says when a take that stays goes on from one in the bin that had pins: they hold its figure no longer afterwards. The question about what cannot be read says first to close the page and open it again, which may make it readable.
- A scene without a recording can be deleted when it has a name, settings, a script or others who play, or was in the list like that: it would stay there for good.
- **A scene of which only a scene file is left that cannot be read** is no empty scene: the card says so, a copy of it can be saved, and it can be deleted. The words speak of voice and movement only where there is a recording. "Delete what cannot be read" is about recordings alone; the scene file goes with the scene.
- A copy is offered while there is a take in it, a kept one, one that waits, or one that cannot be read here, or a scene file that cannot be read. The words behind the dots say what it holds, and that takes that were dropped or replaced are not in it. Where a take of the scene is shorter than its recording, they and the question about the whole scene say that the rest of it is not in the file. Until the recordings are read they say it of any take that may have been cut.
- **Cropped words are still in the file**, and `cropNote` says so to whoever cropped any, and to nobody else (`isCropped` in `speech-lanes.ts`). Before a take was heard in AR a crop beside a rest that was moved, too, cannot be told from the rest: nothing is said then.
- Of a scene of another version nothing is known but that it is there, so the question about it cannot name what goes, and says that.
- That the browser may clear the scenes is said only when there is something to lose.
- **A card does not show how large the figures are, only who is larger.** The height goes by the logarithm of the true one, a person at 0.8 and a squirrel at 0.5 of the stage, within 0.3 and 0.9: true to scale the squirrel would be a dot.
- The order and the colours of the figures go by the character's place in the scene, as in AR.

## Example

```ts
const { card, others, start } = startView(store.getState());
```

## Tests

- `start-view.test.ts` - each card, how tall the figures stand on it, names and copies, tiles, going to a scene and to a file, the questions, what is offered when, trouble with the disk.
