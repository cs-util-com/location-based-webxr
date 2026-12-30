# theater-page.ts

## Purpose

Draws what the director says and hands it every tap, thumb and event of the browser. It decides nothing but whether a tap was meant for what it hit. The page before and after AR is drawn by `start-page.ts`, and only while it is seen.

## Public API

- `startTheaterPage(doc, device?, search?, signal?)` - starts the page in the document of `theater.html`. Throws when an element is missing. `signal` ends what it hears of the window, for a test.

## Invariants & assumptions

- Before AR either the start page or the cast page (`cast-page.ts`) is seen. The back gesture closes the layers of the second (`back-steps.ts`).
- **The picture of the camera takes fingers only where nothing else lies.** `.room` is the lowest layer of the overlay; what a finger there means says `figure-hand.ts`, what comes of it `pin-editor.ts`.
- A finger on the overlay is no `select` of the AR session, and one that rests opens no menu.
- The figure at hand has its name beside it, and the value while that changes (`director.room.tag()`).
- While fingers move or size a figure only the room and the strip are seen. The dock and the bubble keep their places, so that nothing has moved when the hand lets go.
- The sheet of a character takes the place of the dock, the bubble and the pins (`data-sheet` on the overlay), with the strip below it. Together they leave the upper third of the page to the room: the lanes of the strip have what they need up to 20 % of the height, below the whole play and the time marks, the sheet is lower by what these two take, and the settings scroll in what is left. Sideways the sheet is a column on the right, and the strip lies beside it.
- The colours of the marks on the stage are variables of the page, read once at the start (`stage-colours.ts.md`).
- A tap within 350 ms after the question, the open scene or what is behind the dots changed was meant for what stood there before and does nothing. So a finger that taps twice opens the question whether to delete something, and does not answer it.
- Buttons are made anew only when they change: words that follow the play head do not take a button from under a finger.
- A hidden page and `pagehide` end a take at once. Leaving is warned of (`beforeunload`) while a take runs, while anything of the scene is on its way to the disk, and while something is held that could not be written.
- What could not be written is told in AR in a band at the top, with the button to write it again. While a take is made the band has no button.
- While a take is made with the text of the play `.acting` (`script-page.ts`) takes the place of the dock, the strip, the sign of the recording and the place that a thumb holds (`data-text` on the overlay). Without a text it is never seen.
  - `script=glass` in the address lets the room be seen through the page of the script.
- The place that a thumb holds gets a click after every touch. It calls off a count and does nothing to a take.
- Errors nobody expected go into the log of the scene, which the person can hand over. Error reporting starts first (`monitor-start.ts`, the page's first import, app name `theater`); what a report may carry is the framework's rule, and no take data is put into one.
- The page records nothing of its own use.

## Example

```html
<script type="module">
  import { startTheaterPage } from "./src/theater/theater-page.ts";
  startTheaterPage(document);
</script>
```

## Tests

- `theater-speeches.test.ts` - the same page with a scene of two on the disk: a speech is moved, cropped and undone by a finger, stored and played, and nothing is changed while a file is written.
- `theater-page-text.test.ts` - the same page with the text of a play: nothing of it without one, a whole take with one, one that is stopped, the recording of somebody who was acted before.
- `theater-page.test.ts` - the real `theater.html` in jsdom with a fake phone: a take from start to kept with one hand, the count, the hold, interrupts, the strip, a figure that is dragged and sized in the room and its pin, trouble with the disk; and of the start page the scenes and their tiles, names, files, saving, and deleting only by an answer.
- `playwright-tests/theater.spec.js` - in Chromium with real files and a real recorder: a reload in the middle of a take, the take that is there afterwards, a second take while the first plays, a disk without them after the scene is deleted, a scene that is saved, opened again and played, and fifteen scenes on a phone held either way. A reload tells the page that it goes, a crash does not; that one is tested in `theater-director.test.ts`.
- `playwright-tests/theater-pins.spec.js`, `playwright-tests/theater-voice.spec.js`, `playwright-tests/theater-desk.spec.js` - a finger on a figure, its sheet, and the strip below that.
- `playwright-tests/theater-speeches.spec.js` - a speech that is moved by touch.
- `playwright-tests/theater-room.spec.js` - in a made up room, through the real camera: whoever is seen is found by a finger, on every screen; three who stand in one another are taken one after the other, and moved, turned, sized and lifted by real touches; a scene is seen by its ghosts, put down exactly there, moved, and left where it was.
- `playwright-tests/theater-layout.spec.js` - where everything is, in ten states at three sizes, compared with the prototype, and with the word that the browser may clear the recordings, which the prototype does not have.
