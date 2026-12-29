/**
 * The pose worker of the splat trainer page: hands the worker's global scope
 * to the framework's `runPhotoPosesWorker` and holds no logic of its own.
 *
 * @see photo-poses.worker.ts.md
 */

import { runPhotoPosesWorker } from "gps-plus-slam-app-framework/ar/photo-poses-worker";

runPhotoPosesWorker(self);
