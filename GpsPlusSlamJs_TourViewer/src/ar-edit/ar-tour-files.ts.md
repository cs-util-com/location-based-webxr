# ar-tour-files.ts

## Purpose

The files of the open tour that a new item in AR can be made of. The list behind "Add" offers them before the phone's own files.

## Public API

- `tourFilesOf(kind, state, broughtFile): TourFileChoice[]`: the files for an item of `kind`, the newest first. `broughtFile` is `CreatorDocument.broughtFile`.
- `TourFileChoice`: the asset, its `name` for the list, a `fileName` with an extension for the item's title, and a video's `poster`.

## Invariants & assumptions

- A file is called by the name it was chosen under on this phone, else by the first item made of it, else by its kind and a number: a tour's file keeps no name.
- A picture that belongs to something else is left out: a captured photo's own (`freeImageAssets`), a video's poster, a character's drawings. One that a picture item uses as well is in.
- Pure.

## Example

```ts
const [newest] = tourFilesOf("video", tour.state(), tour.broughtFile);
```

## Tests

`ar-tour-files.test.ts`: each kind in a tour that holds all of them, the names, a page without a tour.
