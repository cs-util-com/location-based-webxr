# `ui/splat-scan-surface.ts`

## Purpose

Puts the surface of a scan for a splat on the page: the mark that hides the rest of the recorder, the line and the number of photos over the camera picture, and on the page after the scan why it ended by itself. The way on to the splat is an action of that page (`end-page-model.ts`).

## Public API

- `mountSplatScanSurface({ store, app, depthSamples, endScan }) -> SplatScanSurface`. Mount once, before the first recording.
  - `photoSaved(count)`: a photo was kept, `count` so far. Ignored outside a scan.
  - `photoLost()`: a photo was lost for another reason than the speed.
  - `depthUnavailable()`: the depth sampler gave up.
  - `remove()`: takes everything away again.

## Invariants and assumptions

- **Hiding is CSS only.** `app` gets `data-scan-for="splat"`, and one rule in `styles/app.css` lists what that hides. The scripts that show and hide those elements do not know the mode, so the normal recorder runs the same code. The status pill comes back while it shows an error.
- It follows the store (`recording.isRecording` and the stop step), so it is right for every way a recording starts and ends: Done, the back gesture, an end by the system. The line goes with the first step of the stop.
- `endScan` is called once at most per scan. The reason stays on the end page until the next scan begins.
- Elements it does not find (a trimmed page in a test) are skipped.
- The timer runs only while a scan does. Which line comes is decided in [`splat-scan-lines.ts`](splat-scan-lines.ts.md).

## Example

```ts
const surface = mountSplatScanSurface({
  store,
  app,
  depthSamples,
  endScan,
});
surface.photoSaved(12); // "12 photos"
```

## Tests

- `splat-scan-surface.test.ts`: on the real store: start, stop, a failed stop, a scan without depth, removal.
- `playwright-tests/splat-scan.spec.js`: what is visible on a phone's screen, through the link.
