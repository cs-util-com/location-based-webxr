/**
 * The live page's words for a device or a recording it cannot use: the same
 * as the trainer page's, from the same place. Pure.
 *
 * @see live-refusals.ts.md
 */

import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import { refusalWords } from "../splat-trainer/refusal-words.js";
import type { Refusal } from "./live-slice.js";

/** Null for a device that can train. */
export function deviceRefusal(found: GpuProbe): Refusal | null {
  if (found.kind !== "no-webgpu" && found.kind !== "no-adapter") return null;
  const reason = found.kind === "no-adapter" ? found.detail : null;
  return { ...refusalWords({ kind: found.kind, reason }), again: false };
}

export const recordingRefusal = (
  reason: string,
  code?: "no-depth",
): Refusal => ({
  ...refusalWords({
    ...{ kind: "recording", reason },
    ...(code === undefined ? {} : { code }),
  }),
  again: true,
});
