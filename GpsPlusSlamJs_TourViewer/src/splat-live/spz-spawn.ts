/**
 * A splat's SPZ, or several pieces joined for an editor, made in a worker of
 * its own that ends with the work and takes the library's memory with it.
 *
 * @see spz-spawn.ts.md
 */

import { reportWorkerErrors } from "gps-plus-slam-app-framework/utils/app-monitor";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { within } from "../splat-viewer/time-limit.js";
import type { JoinPart } from "./joined-splat.js";
import type { SplatAnswer, SplatAsk } from "./spz.worker.js";

/** Longer than a slow phone needs for a piece of `PIECE_BYTES`; a larger file
 *  gets more. A worker that never answers must not hold up a save for good, ms
 *  of seen time. */
const LIMIT_MS = 60_000;
/** 250,000 splats. */
const PIECE_BYTES = 62e6;
/** The same for each of several pieces. */
const JOIN_LIMIT_MS = 30_000;

async function inWorker(
  ask: SplatAsk,
  given: ArrayBuffer[],
  limitMs: number,
): Promise<Blob> {
  // From its own address and not from a `blob:`: see the sidecar.
  const worker = reportWorkerErrors(
    new Worker(new URL("./spz.worker.ts", import.meta.url), {
      type: "module",
    }),
  );
  try {
    const answer = await within(
      new Promise<SplatAnswer>((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<SplatAnswer>) =>
          resolve(data);
        worker.onerror = ({ message }) =>
          reject(new Error(message || "its worker did not start"));
        worker.postMessage(ask, given);
      }),
      limitMs,
    );
    if (answer === "late") throw new Error("it took too long");
    if ("error" in answer) throw new Error(answer.error);
    return new Blob([answer.file], { type: "application/octet-stream" });
  } finally {
    worker.terminate();
  }
}

/** Rejects, with the reason, where no SPZ could be made; the PLY is as good. */
export async function spzOf(ply: Blob): Promise<Blob> {
  const bytes = await ply.arrayBuffer();
  return inWorker(
    bytes,
    [bytes],
    LIMIT_MS * Math.max(1, ply.size / PIECE_BYTES),
  );
}

/** A piece's splat, and where along the walk it was made. */
export type JoinedPiece = Omit<JoinPart, "ply"> & { readonly ply: Blob };

/** The pieces as one PLY, turned for editors. Rejects where they cannot be
 *  joined; each is as good by itself. */
export async function joinedOf(
  pieces: readonly JoinedPiece[],
  line: WalkedLine,
): Promise<Blob> {
  const parts = await Promise.all(
    pieces.map(async ({ fromM, toM, ply }) => ({
      ...{ fromM, toM, ply: await ply.arrayBuffer() },
    })),
  );
  return inWorker(
    { parts, line },
    parts.map(({ ply }) => ply),
    JOIN_LIMIT_MS * parts.length,
  );
}
