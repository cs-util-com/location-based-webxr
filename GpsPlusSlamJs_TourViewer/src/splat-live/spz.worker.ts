/**
 * The module Worker that makes an SPZ of a PLY (`../splat-view/spz-file.ts`),
 * so that it does not hold up the page, and so that the library may run at
 * all: see the sidecar. The device seam: not unit-tested; the work is.
 *
 * @see spz.worker.ts.md
 */

import { plyToSpz } from "../splat-view/spz-file.js";

/** What the worker answers to the PLY's bytes. */
export type SpzAnswer =
  { readonly spz: Uint8Array<ArrayBuffer> } | { readonly error: string };

// `self` is typed as `Window` under the app's DOM lib (no webworker lib).
const ctx = self as unknown as {
  postMessage: (message: SpzAnswer, transfer?: Transferable[]) => void;
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<ArrayBuffer>) => void,
  ) => void;
};

ctx.addEventListener("message", ({ data }) => {
  plyToSpz(data).then(
    (spz) => ctx.postMessage({ spz }, [spz.buffer]),
    (err: unknown) =>
      ctx.postMessage({
        error: err instanceof Error ? err.message : String(err),
      }),
  );
});
