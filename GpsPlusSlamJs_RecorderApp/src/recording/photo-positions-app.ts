/**
 * The exact photo positions bound to this page: the switch in the address, the
 * pose worker, the storage estimate and the screen that stays on.
 *
 * @see photo-positions-app.ts.md
 */

import { reportWorkerErrors } from 'gps-plus-slam-app-framework/utils/app-monitor';
import { HANDHELD_PIXELS } from 'gps-plus-slam-app-framework/ar/photo-poses-piece';
import { getBuildInfo } from 'gps-plus-slam-app-framework/utils/build-info';
import { imageInfoOfBlob } from 'gps-plus-slam-app-framework/utils/image-header';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { guardRun } from 'gps-plus-slam-app-framework/utils/run-guard';
import {
  disableBeforeUnloadWarning,
  enableBeforeUnloadWarning,
} from '../ui/navigation';
import {
  startPhotoPositionsJob,
  type PhotoPositionsEnv,
  type PhotoPositionsJob,
  type PhotoPositionsRequest,
} from './photo-positions-job';

const log = createLogger('PhotoPositionsApp');

const env: PhotoPositionsEnv = {
  calculation: {
    // From its own address, not from a `blob:`: that would take the page's
    // policy along, and one without WebAssembly makes it several times slower.
    spawn: () =>
      reportWorkerErrors(
        new Worker(new URL('./photo-poses.worker.ts', import.meta.url), {
          type: 'module',
        })
      ),
    photoSize: async (photo) => {
      const info = await imageInfoOfBlob(photo);
      if (info === null) throw new Error('a photo has no readable size');
      return { width: info.width, height: info.height };
    },
    // Only phones record.
    maxPixels: HANDHELD_PIXELS,
  },
  libraryVersion: () => getBuildInfo().libraryVersion,
  estimate: async () => navigator.storage.estimate(),
  keepAwake: () =>
    guardRun({
      doc: document,
      wakeLock: 'wakeLock' in navigator ? navigator.wakeLock : undefined,
      log: (line) => log.info(line),
    }),
  warnOnLeave: (on) =>
    on ? enableBeforeUnloadWarning() : disableBeforeUnloadWarning(),
};

/**
 * What starts the calculation after a recording, for an address that says
 * exactly `positions=exact` (the key the splat page uses); undefined for any
 * other. Nothing is stored, so the link decides.
 */
export function photoPositionsStarter(
  search: string
): ((request: PhotoPositionsRequest) => PhotoPositionsJob) | undefined {
  return new URLSearchParams(search).get('positions') === 'exact'
    ? (request) => startPhotoPositionsJob(request, env)
    : undefined;
}

/** Calls `end` when the page goes for good, not when the browser keeps it to
 *  come back to: a page that goes cannot use the calculation, and the browser
 *  copy waits for its end. */
export function endPositionsWithPage(
  page: EventTarget,
  end: () => Promise<void>
): void {
  page.addEventListener('pagehide', (event) => {
    if (!(event as PageTransitionEvent).persisted) void end();
  });
}
