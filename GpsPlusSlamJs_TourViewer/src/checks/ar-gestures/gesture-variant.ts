/**
 * What the address of `ar-gestures.html` sets: which gestures are compared,
 * the thresholds, and whether the scene is shown without AR.
 *
 * Sidecar: `gesture-variant.ts.md`.
 */
import type { GestureParams } from "../../ar-edit/ar-gesture";
import { gestureAddress } from "../../ar-edit/ar-gesture-address";

export interface GestureVariant {
  readonly params: GestureParams;
  /** Shown in the page, without AR. */
  readonly desk: boolean;
  /** What the address says and the page does not know, as written there. */
  readonly ignored: readonly string[];
}

export function parseVariant(search: string): GestureVariant {
  const { params, choice, ignored } = gestureAddress(search);
  const desk = choice("view", ["ar", "desk"], "ar") === "desk";
  return { params, desk, ignored };
}
