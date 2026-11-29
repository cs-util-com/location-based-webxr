/**
 * The worker side of the revisit correction, for an app's worker shell.
 *
 * An app's module worker file calls `runRevisitWorker(self)`; the feed
 * (`revisit-correction-feed.ts`) runs the client on the main thread. This
 * module re-exports the library's worker entry on its own, so a worker
 * bundle never pulls in the main-thread side.
 *
 * Sidecar: `revisit-worker.ts.md`.
 */
export {
  runRevisitWorker,
  type RevisitWorkerScope,
} from 'gps-plus-slam-js/revisit-worker';
