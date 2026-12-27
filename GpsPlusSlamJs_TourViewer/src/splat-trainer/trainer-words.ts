/**
 * The words and times the splat trainer page says in more than one place.
 * Pure.
 *
 * @see trainer-words.ts.md
 */

import type { TrainStage } from "./trainer-adapter.js";
import { stretchNo, type TrainerPageState } from "./trainer-page-slice.js";

/** What a print says over its picture while its stretch trains. */
export const STAGE_WORDS: Readonly<Record<TrainStage, string>> = {
  loading: "Loading the trainer",
  preparing: "Preparing the graphics card",
  training: "Training",
  checking: "Checking the result",
};

/** "about 12 min" or "about 2 hours"; empty for a time that is not a
 *  finite, non-negative number of seconds. */
export function minutesText(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const min = Math.max(1, Math.round(seconds / 60));
  return min >= 90 ? `about ${Math.round(min / 60)} hours` : `about ${min} min`;
}

/** What the last save did, as far as the page knows. */
export const savedWord = (s: TrainerPageState): string =>
  s.save.download ? "Download started" : "Saved";

/** "stretch 2", "stretches 1 and 3", "stretches 1, 2 and 3". */
export function stretchesText(
  windows: readonly { readonly index: number }[],
): string {
  const numbers = windows.map((w) => String(stretchNo(w)));
  const last = numbers.pop() ?? "";
  return numbers.length === 0
    ? `stretch ${last}`
    : `stretches ${numbers.join(", ")} and ${last}`;
}
