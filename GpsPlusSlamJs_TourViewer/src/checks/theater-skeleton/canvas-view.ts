/**
 * What of the endless canvas is on the screen, and how fingers and the wheel
 * change that. Places on the canvas are in heights of the figure, x to the
 * right and y up from the feet of the still one.
 *
 * Sidecar: `canvas-view.ts.md`.
 */

import { MathUtils } from "three";

export interface Place {
  readonly x: number;
  readonly y: number;
}
export interface View {
  /** What is in the middle of the screen. */
  readonly x: number;
  readonly y: number;
  /** Pixels for one height of the figure. */
  readonly px: number;
}
export interface Size {
  readonly w: number;
  readonly h: number;
}
/** Pixels of the screen, y down. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** A figure is never smaller, and at the most a hand of it fills a phone. */
export const ZOOM = Object.freeze({ least: 40, most: 9000 });

export const toScreen = (view: View, { w, h }: Size, at: Place): Place => ({
  x: w / 2 + (at.x - view.x) * view.px,
  y: h / 2 - (at.y - view.y) * view.px,
});
export const toCanvas = (view: View, { w, h }: Size, at: Place): Place => ({
  x: view.x + (at.x - w / 2) / view.px,
  y: view.y - (at.y - h / 2) / view.px,
});

/** `on` comes to lie under `under`, at a scale. */
function withUnder(size: Size, on: Place, under: Place, px: number): View {
  const { w, h } = size;
  return {
    x: on.x - (under.x - w / 2) / px,
    y: on.y + (under.y - h / 2) / px,
    px,
  };
}

const clampZoom = (px: number): number =>
  MathUtils.clamp(px, ZOOM.least, ZOOM.most);

/** `times` larger; what is under `at` stays there. */
export const zoomedAt = (
  view: View,
  size: Size,
  at: Place,
  times: number,
): View =>
  withUnder(size, toCanvas(view, size, at), at, clampZoom(view.px * times));

const middleOf = (a: Place, b: Place): Place => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const apart = (a: Place, b: Place): number =>
  Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

/** Two fingers went from one pair of places to another: what was in the
 *  middle between them still is. */
export function pinched(
  view: View,
  size: Size,
  from: readonly [Place, Place],
  to: readonly [Place, Place],
): View {
  const on = toCanvas(view, size, middleOf(...from));
  const px = clampZoom((view.px * apart(...to)) / apart(...from));
  return withUnder(size, on, middleOf(...to), px);
}

/** What is under a finger goes with it. */
export const panned = (view: View, by: Place): View => ({
  ...view,
  x: view.x - by.x / view.px,
  y: view.y + by.y / view.px,
});

/** `what`, from `at.x`, `at.y` in its lower left corner, in the middle of the
 *  free part `free` of the screen, at a scale. */
export function centred(
  size: Size,
  free: Box,
  middle: Place,
  px: number,
): View {
  const under = {
    x: (free.left + free.right) / 2,
    y: (free.top + free.bottom) / 2,
  };
  return withUnder(size, middle, under, clampZoom(px));
}
