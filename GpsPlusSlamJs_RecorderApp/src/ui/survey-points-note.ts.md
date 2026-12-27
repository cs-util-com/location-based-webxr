# `ui/survey-points-note.ts`

## Purpose

The note below the status pill that goes with the survey points in the AR view: how many are shown, the source credit, the warning, and the state of the loading.

## Public API

- `mountSurveyPointsNote({ store, hud, sources }) -> dispose`: adds `#survey-points-note` to the HUD and follows the store. The credit is that of the source the points came from. `dispose` removes it.

## What it says

- **While points are held:** "12 official boundary marks nearby. Source: ..." (or "The nearest 200 official boundary marks. ..." when more are held than drawn), and "Do not dig, do not move a mark, do not enter private land."
- **One status line,** independent of the first part:
  - loading: "Loading survey points..."
  - failed, and while a further attempt for the same cell runs: "Survey points could not be loaded. The recording is not affected."
  - ready without points: "No boundary marks here in this register."
  - ready, but the service had more: "Not all marks of this area could be loaded."
  - no source for the area: "No survey points available for this area."
  - idle: none

## Invariants and assumptions

- **Mounted only with `?surveyPoints=1`** (`main.ts`): without it the element does not exist.
- **Shown only while `recording.isRecording` is true.** The HUD also lies over the session summary.
- **The warning is visible whenever symbols are.** The register does not say that a mark is buried, so nothing here may invite digging.
- **Taps pass through.** `#hud > *` turns pointer events on with the weight of an id, so the rule in `styles/app.css` that turns them off names the note by its id.
- Every text is the app's own; nothing the service sent is shown.

## Example

```ts
mountSurveyPointsNote({ store, hud, sources: [createNwSurveyPointSource()] });
```

## Tests

- `survey-points-note.test.ts`: every phase with and without points, the credit and the warning, hidden outside a recording, and the stylesheet's rule that lets taps through.
