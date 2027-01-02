# `start-page-older.ts`

## Purpose

The page "Older recordings": the opened folder on a map and in a list, the way of the chosen recording, and its replay. It is the same page on a computer and on a phone with AR.

## Public API

- `createOlderPage(root, { store, recordings, openFolder, replay })`: a `StartPageView`.

## What it shows

- No folder yet: what the page is for and "Open recordings folder".
- While a folder is read: the count, and the recordings read so far, which can already be chosen.
- A folder without recordings, and one that cannot be read, with the reason.
- The reference points that were read from the folder, or why that failed.
- A map (`recordings-map.ts`), once a recording has a position.
- A choice of scenario, a search by file name, "Show all", and the list, newest first.
- "Ignore loop closures", and the offer to write map data into older zips, with another try after a refused right or a failed write.
- One main button: open a folder, show all when nothing fits, or replay the chosen recording. From that tap until the replay stands or failed it says "Loading the recording" and is off. When a replay did not start, the line above it says why.

## Invariants & assumptions

- What it narrows by is in `startScreen.older`. Its own state is the map, the way that is drawn, and which rows it has drawn.
- The buttons stay the same elements while a folder is read; only their words change.
- `openFolder` is called within the tap: the browser opens its folder dialog only then.
- A way that arrives after another recording was chosen is dropped.
- The map shows the recordings before a place narrows them, so that the other places stay in reach.

## Example

```ts
createOlderPage(root, { store, recordings, openFolder, replay });
```

## Tests

- `start-screen-mount.test.ts`: opening, listing, choosing, narrowing, the map and the way, map data, progress and failures, the button while a recording loads, names with markup in them.
- `playwright-tests/map-browser.spec.js` and `setup-modal.spec.js` in a browser.
