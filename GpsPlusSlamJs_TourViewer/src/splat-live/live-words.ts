/**
 * What the live splat page says, from its state alone. Pure.
 *
 * @see live-words.ts.md
 */

import type { LiveState } from "./live-slice.js";
import { progressOf } from "./live-slice.js";

const STAGE: Readonly<Record<LiveState["stage"], string>> = {
  photos: "Getting the photos ready",
  "lining-up": "Lining up the photos",
  start: "Making a first splat",
  card: "Preparing the graphics card",
};
const percent = (s: LiveState): string =>
  `${String(Math.floor(progressOf(s) * 100))} %`;

/** The one short text beside the thin line. */
export function mainLine(s: LiveState): string {
  // First: a trainer that stops while AR starts or runs has the more to say.
  if (s.phase === "failed") return s.failure ?? "Training stopped.";
  if (s.ar.status === "starting") return "Starting AR";
  if (s.ar.status === "done")
    return s.ar.early ? "AR test ended early" : "AR test complete";
  switch (s.phase) {
    case "start":
      return "";
    case "reading":
      return `Reading the recording, ${percent(s)}`;
    case "preparing":
      return s.stage === "photos" || s.stage === "lining-up"
        ? `${STAGE[s.stage]}, ${percent(s)}`
        : STAGE[s.stage];
    case "training":
      return `Getting sharper, ${percent(s)}`;
    case "rest":
      return s.lastWasWorse
        ? "This round made it no better, so the one before stays"
        : "Your splat is ready. It can get sharper still";
  }
}

/** A second short line, or "". */
export function sideLine(s: LiveState): string {
  if (s.save === "saved")
    return "The file is saved, or on its way to your downloads.";
  if (s.save === "failed") return "Saving did not work. Try again.";
  if (s.ar.status === "done") return "";
  if (s.phase === "failed") {
    return s.kept === null
      ? "Reload the page to try again."
      : "What you see can still be saved.";
  }
  if (s.ar.status === "error")
    return "AR could not start. Try again, or copy the log for details.";
  if (s.phase === "preparing" && s.stage === "lining-up") {
    return "This can take some minutes, and it makes the splat sharper.";
  }
  if (s.phase === "rest" || s.pieces < 2) return "";
  return "This is a long recording: only its first part becomes a splat here.";
}
