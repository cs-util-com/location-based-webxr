# ar-smaller-picture.ts

## Purpose

A picture chosen on the phone, made smaller by the desktop editor's own step (`editor/asset-shelf/picture-step.ts`) without holding up the camera view.

## Public API

- `smallerPicture(picture, { inWorker?, onPage? }): Promise<Blob | null>`: the smaller file, or null when the picture is better left as it is (a GIF, or a file that would shrink by less than a tenth, `OPTIMIZER_SETTINGS.keepAbove`). Rejects when neither the Worker nor the page can read it. The two steps are given by tests alone.

## Invariants & assumptions

- **In the editor's Worker** (`pictureInWorker` in `optimizer-client.ts`), one for each picture, ended with its answer. A picture of 8192 x 8192 takes about 268 MB once decoded; on the page that held up the camera view.
- **The Worker's page side is loaded with the first picture**, not with the rest of the editing in AR, whose size has a budget (`app-bundle.test.ts`).
- **The page is the way out.** When the Worker is missing, does not load, stops, says that it failed, or has not answered within `LOADED_WITHIN_MS` (20 s, `inTime` in `ar-edit-loader.ts`), the same step runs on the page. The limit counts from the choice of the picture and covers the Worker's page side, its file and its work: on a connection that stalls, none of them fails by itself, and "Add" stays disabled until the picture is there. A picture that takes the Worker longer is made smaller twice. A picture that nobody can read is therefore tried twice.

## Example

```ts
const blob = await smallerPicture(file).catch(() => null);
```

## Tests

`ar-smaller-picture.test.ts`: the Worker alone, the page after a failed Worker, after one that took too long (and not before) and without one, a picture that stays, one that nobody reads. `playwright-tests/ar-add.spec.js` holds that a browser runs it in the Worker.
