/**
 * The live page's module Worker: ties `live-trainer.ts` to the graphics card,
 * the browser's photo decoder and the clock, so that training never holds up
 * the page. The device seam: not unit-tested; the work it runs is.
 *
 * @see live-trainer.worker.ts.md
 */

import { forwardWorkerErrors } from "gps-plus-slam-app-framework/utils/worker-errors";
import type { DecodedPhoto } from "../splat-trainer/worker-train.js";
import {
  createLiveTrainer,
  type FromLive,
  type LiveTrainerDeps,
  type ToLive,
} from "./live-trainer.js";
import { createGpu } from "./splat-js/context.js";
import { GSTrainer } from "./splat-js/trainer.js";

forwardWorkerErrors();

// `self` is typed as `Window` under the app's DOM lib (no webworker lib).
const ctx = self as unknown as {
  postMessage: (message: FromLive) => void;
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<ToLive>) => void,
  ) => void;
};

/** Drawn at half the size until it is less than twice too large, as Splat.js
 *  does it: one draw over a large step would skip pixels. */
const decode: LiveTrainerDeps["decode"] = async (photo, sizeOf) => {
  const bitmap = await createImageBitmap(photo);
  try {
    const { width, height } = sizeOf(bitmap.width, bitmap.height);
    let from: ImageBitmap | OffscreenCanvas = bitmap;
    for (;;) {
      const last: boolean = from.width < 2 * width || from.height < 2 * height;
      const w: number = last ? width : Math.max(width, from.width >> 1);
      const h: number = last ? height : Math.max(height, from.height >> 1);
      const canvas: OffscreenCanvas = new OffscreenCanvas(w, h);
      const g = canvas.getContext("2d", { willReadFrequently: last });
      if (g === null) throw new Error("no 2D canvas in this worker");
      g.imageSmoothingQuality = "high";
      g.drawImage(from, 0, 0, w, h);
      if (last) return g.getImageData(0, 0, w, h) satisfies DecodedPhoto;
      from = canvas;
    }
  } finally {
    bitmap.close();
  }
};

/** A turn of the event loop without a timer's delay: messages come in. */
const turns = new MessageChannel();
let turned: () => void = () => {};
turns.port1.onmessage = () => turned();

const hear = createLiveTrainer((message) => ctx.postMessage(message), {
  createGpu,
  createTrainer: (opts) => GSTrainer.create(opts),
  decode,
  now: () => performance.now(),
  breathe: () =>
    new Promise((resolve) => {
      turned = resolve;
      turns.port2.postMessage(0);
    }),
});

ctx.addEventListener("message", (event) => hear(event.data));
