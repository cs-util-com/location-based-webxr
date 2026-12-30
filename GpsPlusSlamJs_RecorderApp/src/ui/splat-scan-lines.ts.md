# `ui/splat-scan-lines.ts`

## Purpose

Decides the one line a person scanning for a splat reads over the camera picture, and ends the scan on a phone that gives no depth. Facts only: it never says that a scan is good or enough.

## Public API

- `createSplatScanLines({ phase, depthSamples, endScan })`:
  - `start(nowMs)`: a scan begins; everything of the last one is forgotten.
  - `tick(nowMs) -> string | null`: the line to show now. Call it a few times a second while a scan runs.
  - `photoDone(nowMs)`: a photo was kept.
  - `photoLost(nowMs)`: a photo was lost for another reason than the speed (a black picture, a failed capture).
  - `depthUnavailable()`: the depth sampler gave up waiting.
- `START_LINE`, `HOLD_STILL_LINE`, `SLOWER_LINE`, `NO_DEPTH_LINE`: the texts.

## Invariants and assumptions

- One line at a time, the first that holds:
  1. no 3D sensing: `endScan` is called once, with the reason as its text;
  2. tracking is lost: "Hold still a moment.";
  3. too fast: no photo for 2 s although one came before. Photos are due every 250 ms, so the filters held about eight back. It stays at least 1 s;
  4. the first 12 s: the start line, once per scan.
- **No depth is only believed after 5 s of tracked time without a single sample.** Depth needs a pose, and the sampler's own 5 s also run while the phone still looks for its place; ending the scan then would tell a good phone that it cannot scan.
- All times are from the caller's clock in milliseconds (one clock for all calls). A tick counts for 1 s at most, so a page that slept gains no tracked time.
- The 12 s, 2 s and 1 s are chosen by hand, not measured on a phone.
- The state here is what is on screen for the moment, read by nobody else, so it is not in the store.

## Example

```ts
lines.start(performance.now());
setInterval(() => show(lines.tick(performance.now())), 250);
```

## Tests

- `splat-scan-lines.test.ts`: the start line once and for about 12 s, the order of the lines, too fast and its end, no blame before the first photo or after a loss, the end without depth and the cases that must not end it.
