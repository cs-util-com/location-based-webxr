# photo-poses.ts

## Purpose

The page side of the photo poses: hands the photos of one stretch to a worker and comes back with camera poses to train a splat with, and with the lens they belong to. It passes on the library's `requestPhotoPoses` and activates the license first, because a page that trains splats makes no `createSlamAppStore`, which is where the other apps activate theirs.

## Public API

- `requestPhotoPoses(startWorker, job, options?) -> Promise<PhotoPosesOutcome>`
  - `startWorker`: makes the worker from the app's own file that calls `runPhotoPosesWorker(self)` ([photo-poses-worker.ts.md](photo-poses-worker.ts.md)). Called at most once.
  - `job`: the photos (all of one size, in the order of capture) with their recorded raw AR poses, and the 16 numbers of the projection they were taken with.
  - `options`: `onProgress`, `signal`, `timeLimitMs` (default 3 minutes) and `licenseKey` (default the community key).
  - **Resolves in every case but a refused license key,** which rejects before a worker is made. A stop, the time limit and every error resolve to `used: false` with the recorded poses, a `reason` and a `message`.
- `photoPosesLimitMs(photos) -> number`: the `timeLimitMs` every app gives a piece of a walk: 3 minutes, or 3 s for each photo when that is more. Picked, not measured on a phone.
- Types passed on: `PhotoPosesJob`, `PhotoPosesOutcome`, `PhotoPosesLens`, `PhotoPosesProgress`, `PhotoPosesReport`, `PhotoPosesWorkerLike`.

## Invariants & assumptions

- The worker has ended before the promise resolves, so its memory is free for what follows.
- **The corrected poses and the lens belong together:** photos trained with them must be freed from the lens's bend.
- **The lens is in pixels of the photos given, with pixel centres at whole numbers.** Where pixel centres lie at halves (`pinholeFromProjection`), add 0.5 to `cx` and `cy`.
- The calculation is not imported here, only in the worker entry.

## Examples

```ts
const outcome = await requestPhotoPoses(
  () =>
    new Worker(new URL('./photo-poses.worker.ts', import.meta.url), {
      type: 'module',
    }),
  { photos, projection },
  { signal, onProgress: ({ part, done, total }) => show(part, done / total) }
);
```

## Tests

- `photo-poses.test.ts`: a request without a store, the key sent to the worker, a refused key, that the worker entry is not imported, and the time limit of a piece. The library tests the calculation and every way out.
