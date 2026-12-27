/**
 * What a finger in a lane of the open strip means.
 *
 * Sidecar: `strip-targets.ts.md`.
 */

import type { Lane, LaneSpeech, SpeechId } from "./speech-lanes";
import { isSameSpeech, type SpeechSpot } from "./speech-spots";
import { EDIT_PX, type View } from "./strip-view";

export type LaneTarget =
  /** The body of a speech. */
  | { readonly is: "speech"; readonly spot: SpeechSpot }
  /** The grip before a speech, or a handle at one of its ends. */
  | { readonly is: "grip"; readonly spot: SpeechSpot }
  /** A take where nobody speaks in it, or nobody knows. */
  | { readonly is: "take"; readonly takeId: string }
  | { readonly is: "empty" };

/** What a finger is felt over, px: half of a target of 44. */
const REACH_PX = 22;
/** A grip or a handle is drawn this far beside the edge of its speech, px. */
export const BESIDE_PX = 13;
/** Two targets in a lane need this much between them, px. */
const LEAST_GAP_PX = 30;

const idOf = ({ takeId, index }: SpeechId): SpeechId => ({ takeId, index });

/** Whether there is room for a grip before speech `n` of a lane. */
export function hasGrip(
  speeches: readonly LaneSpeech[],
  n: number,
  { perS }: View,
): boolean {
  const before = speeches[n - 1];
  const fromS = before === undefined ? 0 : before.at + before.len;
  return perS >= EDIT_PX && (speeches[n]!.at - fromS) * perS >= LEAST_GAP_PX;
}

/** What is meant at `x` px from the left end of the lanes. `picked` is the
 *  speech that has handles instead of a grip. */
export function targetAt(
  lane: Lane | undefined,
  picked: SpeechId | null,
  view: View,
  x: number,
): LaneTarget {
  if (lane === undefined) return { is: "empty" };
  const px = (s: number): number => (s - view.start) * view.perS;
  const beside: { spot: SpeechSpot; off: number }[] = [];
  let on: SpeechId | null = null;
  lane.speeches.forEach((speech, n) => {
    const [a, b] = [px(speech.at), px(speech.at + speech.len)];
    const id = idOf(speech);
    if (x >= a && x <= b) on = id;
    const toStart = Math.abs(x - a + BESIDE_PX);
    if (picked !== null && isSameSpeech(picked, id)) {
      beside.push({ spot: { ...id, end: "start" }, off: toStart });
      const toEnd = Math.abs(x - b - BESIDE_PX);
      beside.push({ spot: { ...id, end: "end" }, off: toEnd });
    } else if (hasGrip(lane.speeches, n, view)) {
      beside.push({ spot: id, off: toStart });
    }
  });
  const [best] = beside
    .filter(({ off }) => off <= REACH_PX)
    .sort((a, b) => a.off - b.off);
  // A short speech would else be hidden behind the two targets beside it.
  const isBeside = best !== undefined && (on === null || best.off <= BESIDE_PX);
  if (isBeside) return { is: "grip", spot: best.spot };
  if (on !== null) return { is: "speech", spot: on };
  const take = lane.takes.find(
    ({ at, len }) => x >= px(at) && x <= px(at + len),
  );
  return take ? { is: "take", takeId: take.takeId } : { is: "empty" };
}

/** Whether a finger that slides on it changes the play. Where a second is
 *  narrow only the handles do that. */
export const isPulled = (
  target: LaneTarget,
  { perS }: View,
): target is Extract<LaneTarget, { spot: SpeechSpot }> =>
  target.is === "grip" || (target.is === "speech" && perS >= EDIT_PX);
