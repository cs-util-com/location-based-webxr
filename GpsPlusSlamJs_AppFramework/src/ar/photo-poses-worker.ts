/**
 * The worker side of the photo poses, for an app's worker shell.
 *
 * An app's module worker file calls `runPhotoPosesWorker(self)`; the page
 * asks it through `photo-poses.ts`. This module re-exports the library's
 * worker entry on its own, so the calculation is in the worker's bundle only.
 *
 * Sidecar: `photo-poses-worker.ts.md`.
 */
export { runPhotoPosesWorker } from 'gps-plus-slam-js/photo-poses-worker';
