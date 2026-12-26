/**
 * What the sheet of a character shows: how it sounds and moves, in words, and
 * what of it can be changed at the moment.
 *
 * Sidecar: `sheet-view.ts.md`.
 */

import { actorOf, movementOf, voiceOf } from "./actor-settings";
import type { MovementSettings } from "./movement-settings";
import type { PageRootState } from "./page-slice";
import { nameOf, sheetOf } from "./pin-view";
import {
  isUnchanged,
  readyVoiceOf,
  type VoiceSettings,
  type VoiceWay,
} from "./voice/voice-settings";

export interface SheetView {
  readonly name: string;
  /** What went wrong; empty when nothing did. */
  readonly trouble: string;
  /** Another voice is on its way; until then the one before is heard. */
  readonly isMaking: boolean;
  /** The last change of the scene was one of this sheet. */
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly voice: VoiceSettings;
  /** The ready voice that sounds like it. */
  readonly readyId: string | null;
  /** In which way every changed voice is made. */
  readonly way: VoiceWay;
  /** There is a changed voice to compare with. */
  readonly canCompare: boolean;
  readonly movement: MovementSettings;
}

/** Up to each number the words behind it. */
type Scale = readonly (readonly [below: number, words: string])[];

const SCALES = {
  pitch: [
    [-6, "very deep"],
    [-3, "deep"],
    [0, "a little deeper"],
    [4, "a little higher"],
    [8, "high"],
    [Infinity, "squeaky"],
  ],
  size: [
    [-4, "giant"],
    [-2, "big"],
    [0, "a little bigger"],
    [2.5, "a little smaller"],
    [5, "child"],
    [Infinity, "small animal"],
  ],
  rough: [
    [0.35, "a little hoarse"],
    [0.7, "rough"],
    [Infinity, "growling"],
  ],
  smooth: [
    [0.35, "a little steadier"],
    [0.7, "steady"],
    [Infinity, "very steady"],
  ],
} as const satisfies Record<string, Scale>;
const AT_ZERO = {
  pitch: "as you speak",
  size: "your size",
  rough: "clear",
  smooth: "as you moved",
};

/** What the place of a slider means. */
export function wordsOf(key: keyof typeof SCALES, value: number): string {
  if (value === 0) return AT_ZERO[key];
  const scale: Scale = SCALES[key];
  return scale.find(([below]) => value < below)![1];
}

/** `null`: no sheet is open. */
export function sheetView(s: PageRootState): SheetView | null {
  const actorId = sheetOf(s);
  if (actorId === null) return null;
  const { scene, past, future } = s.theater.document;
  const { reason, making, voiceWay: way } = s.page;
  const isOwn = (step: (typeof past)[number] | undefined): boolean =>
    step?.tuned !== undefined && step.actorId === actorId;
  const actor = actorOf(scene, actorId);
  const voice = voiceOf(actor);
  return {
    name: nameOf(scene, actorId),
    trouble: reason ?? "",
    isMaking: making.includes(actorId),
    canUndo: isOwn(past.at(-1)),
    canRedo: isOwn(future.at(-1)),
    voice,
    readyId: readyVoiceOf(voice),
    way,
    canCompare: !isUnchanged(voice),
    movement: movementOf(actor),
  };
}
