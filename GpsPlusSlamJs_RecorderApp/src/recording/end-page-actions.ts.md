# `recording/end-page-actions.ts`

## Purpose

What the two ways on from the page after a recording do: show the recording in 3D and come back, and hand it to the splat page.

## Public API

- `createEndPageActions(deps) -> EndPageActions`
  - `showIn3d()`: plays the finished zip of this recording. Never rejects; "opening" and "failed" are in the store (`state/end-page-slice.ts`). A tap while it opens does nothing.
  - `backFrom3d()`: ends the replay. Called once the step back in the history was taken.
  - `createSplat()`: has the copy made (`scan-handover-app.ts`) and goes to the splat page with its id. Without a proven file it goes to the page that asks for one, and only after a share. Never rejects.

## Invariants

- **Nothing here changes what the store knows of the recording.** The replay has a store of its own that writes nothing, and plays the zip in memory, not the browser copy.
- **Back leads to the page after the recording,** because the 3D view is one step further in the history.
- When the page was left while a replay or a copy was under way, neither shows nor leads anywhere.
- What the ended AR session still draws is let go of before the replay starts: it uses the same markers.

## Example

```ts
const actions = createEndPageActions(deps);
await actions.showIn3d(); // the browser's Back leads to actions.backFrom3d()
```

## Tests

- `end-page-actions.test.ts`: exactly this zip, the way back, a failure, leaving meanwhile, each way to the splat page.
- `playwright-tests/end-page.spec.js`: both in the real app.
