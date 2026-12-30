/**
 * The module Worker that makes an SPZ of a PLY (`../splat-view/spz-file.ts`),
 * so that it does not hold up the page, and so that the library may run at
 * all: see the sidecar. It joins the pieces of a walk for an editor too. The
 * device seam: not unit-tested; the work is.
 *
 * @see spz.worker.ts.md
 */

import { forwardWorkerErrors } from "gps-plus-slam-app-framework/utils/worker-errors";
import { toEditorFrame } from "../splat-view/editor-frame.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { plyToSpz } from "../splat-view/spz-file.js";
import { type JoinPart, joinSplats } from "./joined-splat.js";

forwardWorkerErrors();

/** A PLY to make an SPZ of, or pieces to make one PLY for an editor of. */
export type SplatAsk =
  | ArrayBuffer
  | { readonly parts: readonly JoinPart[]; readonly line: WalkedLine };
/** The file asked for. */
export type SplatAnswer =
  { readonly file: Uint8Array<ArrayBuffer> } | { readonly error: string };

const made = async (ask: SplatAsk): Promise<Uint8Array<ArrayBuffer>> =>
  ask instanceof ArrayBuffer
    ? plyToSpz(ask)
    : new Uint8Array(toEditorFrame(joinSplats(ask.parts, ask.line)));

// `self` is typed as `Window` under the app's DOM lib (no webworker lib).
const ctx = self as unknown as {
  postMessage: (message: SplatAnswer, transfer?: Transferable[]) => void;
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<SplatAsk>) => void,
  ) => void;
};

ctx.addEventListener("message", ({ data }) => {
  made(data).then(
    (file) => ctx.postMessage({ file }, [file.buffer]),
    (err: unknown) =>
      ctx.postMessage({
        error: err instanceof Error ? err.message : String(err),
      }),
  );
});
