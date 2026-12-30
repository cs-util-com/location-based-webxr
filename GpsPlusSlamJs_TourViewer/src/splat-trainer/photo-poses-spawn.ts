/**
 * The page's own `LineUp`: the real pose worker and the browser's photo
 * decoder. `splat-main.ts` loads this module only once a sharper version asks
 * for corrected positions, the live page only once a recording has no stored
 * ones, and with it everything behind it.
 *
 * @see photo-poses-spawn.ts.md
 */

import { reportWorkerErrors } from "gps-plus-slam-app-framework/utils/app-monitor";
import { HANDHELD_PIXELS } from "gps-plus-slam-app-framework/ar/photo-poses-piece";

import { createLineUp, type LineUp } from "./line-up.js";

export const lineUpPhotos = (handheld: boolean): LineUp =>
  createLineUp({
    ...(handheld ? { maxPixels: HANDHELD_PIXELS } : {}),
    // From its own address, unlike the training worker: a `blob:` worker takes
    // the page's policy along, which switches WebAssembly off in it.
    spawn: () =>
      reportWorkerErrors(
        new Worker(new URL("./photo-poses.worker.ts", import.meta.url), {
          type: "module",
        }),
      ),
    photoSize: async (photo) => {
      const bitmap = await createImageBitmap(photo);
      const { width, height } = bitmap;
      bitmap.close();
      return { width, height };
    },
  });
