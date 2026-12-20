# theater-check.ts

## Purpose

Wires `theater-check.html`: one step on screen at a time, its result in plain words, and at the end one file with all numbers.

## Public API

- `startTheaterCheck(doc, deps?)` - `deps` replaces the hardware, the storage, the file hand-off and the clock. Throws when the page lacks one of its elements.

## Invariants & assumptions

- All state is in the store of `theater-check-store.ts`; every change renders the page.
- The page shows it as `#status[data-state]`: `idle`, `busy`, `done` or `error` (then `role="alert"`).
- A browser that forbids its storage does not stop the page; it then warns before it is closed.
- While a step runs every button is disabled, except Stop in AR; every outcome enables them again.
- A step that failed adds a failure to the file, which can be sent with nothing else in it. A run whose words ask for another try is kept, gets no check mark and is listed as one to repeat.
- The file is shared where the phone can share it, else saved, with the framework's `shareOrDownloadBlob`.

## Tests

- `theater-check.test.ts` (jsdom, the page's own markup) - all steps to the file, an answer in the file, failures, a phone without AR, Stop, a reload, a blocked storage, an early end, a run that could not be judged, the answer about the earphones, a file that was not handed over.
