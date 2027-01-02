# `ui/end-page-model.ts`

## Purpose

What the page after a recording offers: its four actions, which of them is the main one, and the one line above that. Pure: store state in, words out. `end-page.ts` draws it.

## Public API

- `describeEndPage(state, forSplat?) -> EndPageView`:
  - `main`: `share`, `show3d`, `splat` or `again` (never `again` today).
  - `hint`: the line above the main button.
  - `actions`: for each of the four its `label`, one line of `text` (what it does, what it waits for, or why it cannot), `disabled` and `busy`.
- `forSplat`: the recording was a scan for a splat.
- Never throws; a store without one of the slices reads as that slice's start.

## Invariants

- **The main button is Share until the zip has left the page or is known to be saved,** then "Show recording in 3D". After a scan for a splat it is "Create splat", unless none can be made or the zip has to be shared for it first. After a failed packing it is always the retry.
- **A file that was written but not proven whole counts as not saved** (`doubted`, or positions that ended in doubt): Share stays the main button.
- **Nothing starts from a zip that is not ready,** and New recording waits while the zip is built or written. Pinned by the property test.
- "Show recording in 3D" needs no saved file, only the finished zip, and works while the exact positions are calculated; not while they are written.
- "Create splat" stays there for a recording that cannot become one (no photos, fewer than `MIN_SPLAT_PHOTOS`, no depth, a zip larger than the splat page opens) and says why. It waits for the exact positions, so that the splat gets them. Where no file is proven, it asks for the share first, and then leads to the page that asks for that file.

## Example

```ts
const { main, hint, actions } = describeEndPage(store.getState(), false);
actions.splat.text; // "It has no 3D data to make a splat from."
```

## Tests

- `end-page-model.test.ts`: the main button, the line above it and each action in every state.
- `end-page-model.property.test.ts`: over random states every action has words, and nothing starts from a zip that is not ready.
