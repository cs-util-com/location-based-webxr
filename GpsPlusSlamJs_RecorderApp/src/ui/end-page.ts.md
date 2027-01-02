# `ui/end-page.ts`

## Purpose

Draws the four actions of the page after a recording from the store: three as rows, the main one as the button pinned at the foot. It also takes the page out of the way while the recording is shown in 3D. The numbers, errors and the map of the page are drawn by `session-summary.ts`.

## Public API

- `wireEndPage(store, { forSplat, onShow3d, onCreateSplat }) -> () => void`: draws now and on every change; returns what ends that. Throws when the page lacks one of its elements (`#session-summary-panel`, `#summary-actions`, `#summary-main`, `#summary-footnote`, `#btn-replay-back` and the four buttons).

## Invariants

- **Each action is one button for good.** It moves between its row and the foot, so a tap always runs the action it says. The focus moves with it.
- What the buttons say comes from `end-page-model.ts` alone. The taps of Share and New recording are bound in `session-summary.ts`.
- While the routing slice says `replay`, the page is hidden and `inert` but stays as it is, so the way back finds its data, its scroll position and its map. Only then `#btn-replay-back` is there; its tap is the browser's own step back. Then the focus is on "Show recording in 3D" again.

## Example

```ts
wireEndPage(store, {
  forSplat: false,
  onShow3d: () => void actions.showIn3d(),
  onCreateSplat: () => void actions.createSplat(),
});
```

## Tests

- `end-page.test.ts`, on the markup of `index.html`: places, words, taps, the focus, stepping aside, the end.
- `playwright-tests/end-page.spec.js`: the way to the 3D view and back, and both ways on in view at four window sizes.
