/**
 * Starts the real Worker of the character-sheet cut, for the pages that cut.
 *
 * @see spawn-cut-worker.ts.md
 */

import type { CutWorker } from "./cut-client.js";

/** For `createCutClient`. Throws where the browser refuses a Worker. */
export const spawnCutWorker = (): CutWorker =>
  // The bundler finds the Worker by these very words.
  new Worker(new URL("./character-cut.worker.ts", import.meta.url), {
    type: "module",
  }) as unknown as CutWorker;
