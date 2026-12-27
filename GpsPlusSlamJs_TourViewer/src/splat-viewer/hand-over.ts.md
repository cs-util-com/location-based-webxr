# hand-over.ts

## Purpose

Hands a walk from the splat trainer page to the viewer in another tab, without
a file and without a second copy of the stretches.

## Public API

- `offerWalk(from, parts) -> stop` - the trainer page: answers viewers that ask
  for the page named `from`. `parts(stretch)` gives the manifest and the
  stretches' Blobs, or null when there is nothing to show. It is asked again
  each time, so a stretch the person discarded meanwhile is not handed over
  (`partsToLookAt`); the viewer then hears no answer.
- `askForWalk({ from, stretch }, waitMs?) -> Promise<SplatParts | null>` - the
  viewer: null when nobody answers within 10 s. It asks again every 2 s.
- `viewerLink(ask)` - the viewer's address as a link on the trainer page.
- `viewerLinks(from)` - the same for each stretch of one page, or undefined where
  `canHandOver()` is false.
- `canHandOver()` - false in a browser without `BroadcastChannel`. There
  `offerWalk` does nothing, `askForWalk` gives null at once, and the trainer
  page offers no link.
- `pageName()` - a random name for one opened page.

## Invariants & assumptions

- **A `BroadcastChannel`, not `window.opener`:** the link stays a plain link
  that opens in a new tab in any way a person likes, and reloading the viewer
  works for as long as the trainer page is open.
- **A Blob is handed on by reference.** The browser keeps its bytes once, for
  both tabs, until neither needs them.
- Only pages of this site hear the channel. What arrives is checked all the
  same: the shape here, the manifest and each PLY in `openSplatParts`.
- When the trainer page is closed its walk is gone, unless it was saved. A
  browser that puts the tab to sleep (phones do) looks the same to the viewer.

## Example

```ts
const stop = offerWalk(name, (stretch) => partsFor(stretch));
link.href = viewerLink({ from: name, stretch: 3 });
```

An ask may name the `version` (`first` or `sharper`) of its stretch; without it
the one that would be saved is handed over.

## Tests

`hand-over.test.ts`; that the trainer page offers no link without the channel in
`src/splat-trainer/trainer-page.test.ts`; between two tabs in
`playwright-tests/splat-viewer.spec.js`, and from the trainer page by its own
link in `playwright-tests/splat-trainer-gpu.spec.js`.
