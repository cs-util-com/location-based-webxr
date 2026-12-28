# `ui/photo-positions-line.ts`

## Purpose

The line directly under the title of the summary that tells how the exact photo positions are coming along, with a bar and "Skip".

## Public API

- `describePhotoPositions(state)`: `{ text, bar, skip }`, or null for no line (`off`).
  - `running`: "Improving photo positions, piece 2 of 5" with the bar over all pieces and Skip. Without the count while it is not known, and for a single piece.
  - `saving`: "Saving, a moment".
  - `done`: "Photo positions improved".
  - `kept`: "Kept the recorded positions".
  - `failed`: the zip could not be checked; Share saves it again, and the recording is still in the browser.
- `wirePhotoPositionsLine(store, onSkip) -> () => void`: draws it now and on every change; returns what takes it off. Throws when the page lacks one of its elements (`index.html`, `#summary-positions`).

## Invariants & assumptions

- The line scrolls out of view before the buttons come, so a button that waits says so itself (`session-export-view.ts`, the same words).
- No list of pieces and no reason for a kept position: a person can do nothing with them. They are in the log.
- The text is a status for screen readers and is written only when it changes; the bar is not read out.

## Example

```ts
wirePhotoPositionsLine(store, () => handlers.skipPhotoPositions());
```

## Tests

`photo-positions-line.test.ts`, on the page's own HTML: its place, each state's words, the bar and Skip.
