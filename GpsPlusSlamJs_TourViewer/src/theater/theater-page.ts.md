# theater-page.ts

## Purpose

Draws what the director says and hands it every tap, thumb and event of the browser. It decides nothing but whether a tap was meant for what it hit.

## Public API

- `startTheaterPage(doc, device?, search?, signal?)` - starts the page in the document of `theater.html`. Throws when an element is missing. `signal` ends what it hears of the window, for a test.

## Invariants & assumptions

- **The picture of the camera takes fingers only where nothing else lies.** `.room` is the lowest layer of the overlay; what a finger there means says `figure-hand.ts`, what comes of it `pin-editor.ts`.
- A finger on the overlay is no `select` of the AR session, and one that rests opens no menu.
- The figure at hand has its name beside it, and the value while that changes (`director.room.tag()`).
- While fingers move or size a figure only the room and the strip are seen. The dock and the bubble keep their places, so that nothing has moved when the hand lets go.
- The sheet of a character takes the place of the dock, the bubble and the pins (`data-sheet` on the overlay); sideways it is a column on the right.
- The colours of the marks on the stage are variables of the page, read once at the start (`stage-colours.ts.md`).
- A tap within 350 ms after the question changed was meant for what stood there before and does nothing. So a finger that taps twice opens the question whether to delete something, and does not answer it.
- The focus goes to that question when it opens, and afterwards back to where it was asked. What came of it is read out as the page's status.
- Buttons are made anew only when they change: words that follow the play head do not take a button from under a finger.
- A hidden page and `pagehide` end a take at once. Leaving is warned of (`beforeunload`) while a take runs, while anything of the scene is on its way to the disk, and while something is held that could not be written.
- What could not be written is told in AR in a band at the top, with the button to write it again. While a take is made the band has no button.
- The place that a thumb holds gets a click after every touch. It calls off a count and does nothing to a take.
- Errors nobody expected go into the log of the scene, which the person can hand over. Error reporting starts first; what a report may carry is the framework's rule, and no take data is put into one.
- The page records nothing of its own use.

## Example

```html
<script type="module">
  import { startTheaterPage } from "./src/theater/theater-page.ts";
  startTheaterPage(document);
</script>
```

## Tests

- `theater-page.test.ts` - the real `theater.html` in jsdom with a fake phone: a take from start to kept with one hand, the count, the hold, interrupts, the strip, a figure that is dragged and sized in the room and its pin, saving, trouble with the disk, deleting only by an answer.
- `playwright-tests/theater.spec.js` - in Chromium with real files and a real recorder: a reload in the middle of a take, the take that is there afterwards, a second take while the first plays, and a disk without them after the scene is deleted. A reload tells the page that it goes, a crash does not; that one is tested in `theater-director.test.ts`.
- `playwright-tests/theater-pins.spec.js`, `playwright-tests/theater-voice.spec.js` - a finger on a figure, and its sheet.
- `playwright-tests/theater-room.spec.js` - in a made up room, through the real camera: whoever is seen is found by a finger, on every screen; three who stand in one another are taken one after the other, and moved, turned, sized and lifted by real touches.
- `playwright-tests/theater-layout.spec.js` - where everything is, in ten states at three sizes, compared with the prototype, and with the word that the browser may clear the recordings, which the prototype does not have.
