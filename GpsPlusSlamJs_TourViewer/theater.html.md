# theater.html

## Purpose

Act out a scene with a phone: one person plays a character with their voice and by moving the phone, and sees it played back in AR, the voice coming from the figure. Served at `/tour/theater.html`; no page links to it yet.

## What it does

- Start page: says where the recordings stay, starts AR, saves the recordings as a zip or the log alone.
- In AR: put the stage on the floor, tap a name on the strip, record, watch, keep.
- A take ends by resting a thumb on the screen, after 3 minutes, or when anything interrupts it.
- A take that was interrupted, also by a crash, is there the next time and waits for a decision.
- The king is the only character so far, and earlier takes are silent while a new one is recorded.

## Behaviour

- Recordings stay in this browser on this phone. No recording is sent; the saved file is the copy that travels. It holds the voice and movement of the takes that were kept or not decided about. Reports of errors are sent, without any of a take.
- `?voice=raw` turns off the browser's voice processing. The settings of the sound are those of `src/theater/hearing.ts`.
- Needs Chrome on an Android phone with Google Play Services for AR. Without AR the page says so; saving still works.
- There is one scene, the one made last. A new one is not offered, as the page could not go back to the old one.
- Two tabs cannot have the same scene open: the second one says so.

## Code

- `src/theater/theater-page.ts` draws the page, `theater-director.ts` runs the flow, `page-view.ts` holds the words, `theater.css` the looks.

## Tests

- `src/theater/theater-page.test.ts`: this file in jsdom, with the phone replaced.
- `playwright-tests/theater.spec.js`: a take survives a reload in the middle of it, in Chromium without AR.
- What only a phone can show: the stage on a real floor, a real microphone, where a voice seems to come from.
