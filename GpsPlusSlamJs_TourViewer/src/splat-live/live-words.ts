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
    case "failed":
      return s.failure ?? "Training stopped.";
  }
}

/** A second short line, or "". */
export function sideLine(s: LiveState): string {
  if (s.save === "saved")
    return "The file is saved, or on its way to your downloads.";
  if (s.save === "failed") return "Saving did not work. Try again.";
  if (s.phase === "failed") {
    return s.kept === null
      ? "Reload the page to try again."
      : "What you see can still be saved.";
  }
  if (s.phase === "rest" || s.pieces < 2) return "";
  return "This is a long recording: only its first part becomes a splat here.";
}
