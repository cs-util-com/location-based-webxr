# `ui/summary-measurements.ts`

## Purpose

Shows the measurements of the finished recording on the summary, with a button that copies them as text.

## Public API

- `renderSummaryMeasurements(items?)`: draws `measurementList` into `#summary-measurements-block` of `index.html`. Hides the block without items. Does nothing on a page without the block.

## Invariants and assumptions

- **The button says how the copying went:** "Copying…" and disabled while it runs, then "Copied" or "Could not copy. Try again", and usable again in both cases (`copyWithFeedback` of the framework). Each new summary starts with "Copy as text".
- All text is set as text, never as markup.
- No file is written: the measurements are in the recording itself.

## Example

```ts
renderSummaryMeasurements(measurementList(view));
```

## Tests

`summary-measurements.test.ts`, on the markup of `index.html`.
