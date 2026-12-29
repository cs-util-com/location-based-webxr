/**
 * A splat's SPZ, made in a worker of its own that ends with the work and
 * takes the library's memory with it.
 *
 * @see spz-spawn.ts.md
 */

import { within } from "../splat-viewer/time-limit.js";
import type { SpzAnswer } from "./spz.worker.js";

/** Longer than a slow phone needs. A worker that never answers must not hold
 *  up a save for good, ms of seen time. */
const LIMIT_MS = 60_000;

/** Rejects, with the reason, where no SPZ could be made; the PLY is as good. */
export async function spzOf(ply: Blob): Promise<Blob> {
  const bytes = await ply.arrayBuffer();
  // From its own address and not from a `blob:`: see the sidecar.
  const worker = new Worker(new URL("./spz.worker.ts", import.meta.url), {
    type: "module",
  });
  try {
    const answer = await within(
      new Promise<SpzAnswer>((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<SpzAnswer>) => resolve(data);
        worker.onerror = ({ message }) =>
          reject(new Error(message || "its worker did not start"));
        worker.postMessage(bytes, [bytes]);
      }),
      LIMIT_MS,
    );
    if (answer === "late") throw new Error("it took too long");
    if ("error" in answer) throw new Error(answer.error);
    return new Blob([answer.spz], { type: "application/octet-stream" });
  } finally {
    worker.terminate();
  }
}
