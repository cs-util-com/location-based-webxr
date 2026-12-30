/**
 * The live page's words for a device or a recording it cannot use: the same
 * as the trainer page's, from the same place. Pure.
 *
 * @see live-refusals.ts.md
 */

import type { GpuProbe } from "../splat-trainer/trainer-adapter.js";
import { refusalWords } from "../splat-trainer/refusal-words.js";
import { TROUBLES } from "../splat-viewer/viewer-words.js";
import type { Refusal } from "./live-slice.js";
import type { BadFile } from "./sort-file.js";

/** What is wrong with a chosen file that is of neither kind. */
export function fileRefusal(kind: BadFile): Refusal {
  if (kind === "neither")
    return {
      head: "This file is neither a recording nor a saved splat",
      body: [
        'Choose the zip file of a walk from the Recorder app, or one that this page saved: its name ends in "-splat.zip".',
      ],
    };
  const { title, text } = TROUBLES[kind];
  return { head: title, body: [text] };
}

/** The part of the page that makes splats did not arrive. */
export const NOT_LOADED: Refusal = {
  head: "This page could not be loaded whole",
  body: [
    "The part that makes splats is missing. Check the connection, then reload the page and open the recording again.",
  ],
};

/** Null for a device that can train. */
export function deviceRefusal(found: GpuProbe): Refusal | null {
  if (found.kind !== "no-webgpu" && found.kind !== "no-adapter") return null;
  const reason = found.kind === "no-adapter" ? found.detail : null;
  const { head, body } = refusalWords({ kind: found.kind, reason });
  return {
    head,
    body: [...body, "A splat you saved opens here all the same."],
  };
}

export const recordingRefusal = (reason: string, code?: "no-depth"): Refusal =>
  refusalWords({
    ...{ kind: "recording", reason },
    ...(code === undefined ? {} : { code }),
  });
