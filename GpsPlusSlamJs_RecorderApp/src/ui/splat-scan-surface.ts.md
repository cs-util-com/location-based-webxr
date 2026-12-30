# `ui/splat-scan-surface.ts`

## Purpose

Puts the surface of a scan for a splat on the page: the mark that hides the rest of the recorder, the line and the number of photos over the camera picture, and on the end page the reason of a scan that ended by itself and the way on to the splat.

## Public API

- `mountSplatScanSurface({ store, app, depthSamples, endScan, leaveFor }) -> SplatScanSurface`. Mount once, before the first recording.
  - `photoSaved(count)`: a photo was kept, `count` so far. Ignored outside a scan.
  - `photoLost()`: a photo was lost for another reason than the speed.
  - `depthUnavailable()`: the depth sampler gave up.
  - `remove()`: takes everything away again.

## Invariants and assumptions

- **Hiding is CSS only.** `app` gets `data-scan-for="splat"`, and one rule in `styles/app.css` lists what that hides. The scripts that show and hide those elements do not know the mode, so the normal recorder runs the same code. The status pill comes back while it shows an error.
- It follows the store (`recording.isRecording` and the stop step), so it is right for every way a recording starts and ends: Done, the back gesture, an end by the system. The line goes with the first step of the stop.
- `endScan` is called once at most per scan. The reason stays on the end page until the next scan begins.
- **"Continue"** leads to `/splat/?scan={id}` for the scan just made. Until its zip is safe in the file and the copy for that page is over, it says "Saving your scan..." and has no address, because leaving then would leave a scan no page can open. A copy that failed opens it as well: the splat page then asks for the file.
- **Without a zip that is proven whole there is no such link.** One line says why and what to do: tap Share to save the scan, then choose that file on the splat page. After a share, or the download in its place, it only says to choose that file there: a share proves nothing about the file, so the line does not call it safe. The recording also stays in the browser. When packing failed, the summary says so itself, and its Retry packs again.
- **A scan without a photo or without depth has no such link either,** and one line says that no splat can be made of it. The reason of a scan that ended by itself stands instead, where there is one.
- A plain tap goes through `leaveFor`, which leaves no step of the recorder in the history; with a key held the browser opens its own tab.
- Elements it does not find (a trimmed page in a test) are skipped.
- The timer runs only while a scan does. Which line comes is decided in [`splat-scan-lines.ts`](splat-scan-lines.ts.md).

## Example

```ts
const surface = mountSplatScanSurface({
  store,
  app,
  depthSamples,
  endScan,
  leaveFor,
});
surface.photoSaved(12); // "12 photos"
```

## Tests

- `splat-scan-surface.test.ts`: on the real store: start, stop, a failed stop, a scan without depth, the way on in every state of the zip and its copy, the line where there is none, before and after a share, removal.
- `playwright-tests/splat-scan.spec.js`: what is visible on a phone's screen, through the link.
