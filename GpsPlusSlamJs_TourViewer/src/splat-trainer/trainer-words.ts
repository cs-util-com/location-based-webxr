/**
 * The words and times the splat trainer page says in more than one place.
 * Pure.
 *
 * @see trainer-words.ts.md
 */

import type { TrainStage } from "./trainer-adapter.js";
import type { TrainerPageState } from "./trainer-page-slice.js";

/** What the trainer does, for the picture and the bar. */
export const STAGE_WORDS: Readonly<Record<TrainStage, string>> = {
  loading: "Loading the trainer",
  "lining-up": "Lining up the photos",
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
