# `ui/photo-positions-line.ts`

## Purpose

The line directly under the title of the summary that tells how the exact photo positions are coming along, with a bar and "Skip".

## Public API

- `wirePhotoPositionsLine(store, onSkip) -> () => void`: draws the line now and on every change; returns what takes it off. Throws when the page lacks one of its elements (`index.html`, `#summary-positions`).

## What it shows

- `off`: no line.
- `running`: "Improving photo positions, piece 2 of 5" with the bar over all pieces and Skip. Without the count while it is not known, and for a single piece.
- `saving`: "Saving, a moment".
- `done`: "Photo positions improved".
- `kept`: "Kept the recorded positions".
- `failed`: the zip may not be whole, whether something was written or not; Share saves it again, and the recording is still in the browser.

## Invariants & assumptions

- The line scrolls out of view before the buttons come, so a button that waits says so itself (`session-export-view.ts`, the same words).
- No list of pieces and no reason for a kept position: a person can do nothing with them. They are in the log.
- The text is a status for screen readers and is written only when it changes; the bar is not read out. The line is on the page from the start, empty and without height, since a status that appears together with its first text can be missed.
- When Skip goes while it has the focus, the text takes the focus.

## Example

```ts
wirePhotoPositionsLine(store, () => handlers.skipPhotoPositions());
```

## Tests

`photo-positions-line.test.ts`, on the page's own HTML: its place, each state's words, the bar, Skip, and where the focus goes.
