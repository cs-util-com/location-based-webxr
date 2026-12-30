/**
 * Revisit correction Web Worker shell (the only app-side worker code the
 * revisit correction needs).
 *
 * All logic lives in the library: this hands the worker's global scope to
 * `runRevisitWorker`. Vite bundles this module when referenced via
 * `new Worker(new URL('./revisit-correction.worker.ts', import.meta.url), { type: 'module' })`
 * (see `../ar/wire-revisit-correction.ts`).
 */

import { forwardWorkerErrors } from 'gps-plus-slam-app-framework/utils/worker-errors';
import { runRevisitWorker } from 'gps-plus-slam-app-framework/ar/revisit-worker';

forwardWorkerErrors();

runRevisitWorker(self);
