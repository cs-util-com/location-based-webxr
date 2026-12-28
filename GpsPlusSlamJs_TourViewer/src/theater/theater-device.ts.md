# theater-device.ts

## Purpose

The phone as the theater page sees it, in one object: AR, the microphone, the sound, the maker of changed voices, the pictures of the controls around a figure, the files, and the way out for a file. Tests put others in their place.

## Public API

- `theaterDevice() -> TheaterDevice` - this phone. Its parts reject as the browser does; `files()` rejects with words to show.
  - `createFigure(libraryId, own?)` - the figure for AR of a character that this page paints, or of one that looks like `own`. Throws for one that nobody paints.
  - `pictureOf(libraryId, own?)` - how the same looks, a data URL, painted as for AR, in the shape of its picture and at most 512 x 512 px. It never holds up what is drawn first.
  - `readFigure(file, figure)` - the pictures of an own figure (`own-picture.ts`).
- `outputKinds(devices)` - the kinds of what can play sound here, in words such as `bluetooth, phone`; `unknown` when the browser says nothing.
- `storageFacts(storage)` - `null` for what the browser does not say. Never rejects.

## Invariants & assumptions

- `clipboard` - what was copied last, read and written; both reject when the browser refuses.
- `castPictures`, `characters` and `showFigure` are for the cast page: `cast-pictures.ts`, `saved-characters.ts`, `figure-show.ts`.
- `window.__theaterDevice` replaces parts of it only in the dev server. A production build has no such branch.
- `outputKinds` says what is there and not what is in use, which the browser does not tell. Names of devices are personal and do not leave this module.
- `handOver` is `false` when the person closed the share sheet: that is no error.

## Example

```ts
const device = theaterDevice();
if (await device.isArThere()) await device.openMic(true);
```

## Tests

- `theater-device.test.ts` - kinds and no names, a browser that says little, the shape of a wide own picture, no other device from a page outside of development.
- `playwright-tests/theater.spec.js` - the page with a device without AR.
