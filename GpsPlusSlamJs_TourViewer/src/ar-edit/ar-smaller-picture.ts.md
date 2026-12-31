# ar-smaller-picture.ts

## Purpose

A picture chosen on the phone, made smaller by the desktop editor's own step (`editor/asset-shelf/picture-step.ts`) without holding up the camera view.

## Public API

- `smallerPicture(picture, { inWorker?, onPage? }): Promise<Blob | null>`: the smaller file, or null when the picture is better left as it is (a GIF, or a file that would shrink by less than a tenth, `OPTIMIZER_SETTINGS.keepAbove`). Rejects when neither the Worker nor the page can read it. The two steps are given by tests alone.

## Invariants & assumptions

- **In the editor's Worker** (`pictureInWorker` in `optimizer-client.ts`), one for each picture, ended with its answer. A picture of 8192 x 8192 takes about 268 MB once decoded; on the page that held up the camera view.
- **The Worker's page side is loaded with the first picture**, not with the rest of the editing in AR, whose size has a budget (`app-bundle.test.ts`).
- **The page is the way out.** When the Worker is missing, does not load, stops, or says that it failed, the same step runs on the page. A Worker that goes silent counts as stopped after `OPTIMIZER_SILENCE_MS`. A picture that nobody can read is therefore tried twice.

## Example

```ts
const blob = await smallerPicture(file).catch(() => null);
```

## Tests

`ar-smaller-picture.test.ts`: the Worker alone, the page after a failed Worker and without one, a picture that stays, one that nobody reads. `playwright-tests/ar-add.spec.js` holds that a browser runs it in the Worker.
