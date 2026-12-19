/**
 * The numbers of the zoom from the city to the globe (`?world`, a trial):
 * when the globe draws, how the camera's lens and clip range change on the
 * way, how wide the hole in the globe's terrain is, and the hands-off run's
 * distances. Pure: no scene, no clock.
 *
 * @see world-hand-over.ts.md
 */
import { smoothstep } from "./easing.js";

export type WorldMode = "zoom" | "on";

export const WORLD_HAND_OVER = Object.freeze({
  /** Camera to target, metres: beyond it the globe is loaded and drawn. */
  outM: 2000,
  /** On the way back, under it the city draws alone again. */
  backM: 1500,
  /** The looks blend between these two distances. */
  blendFromM: 2000,
  blendToM: 4000,
  globeFovDeg: 50,
  /**
   * The near scene's exposure on the globe, of its own: the map's colours are
   * about twice as bright as the satellite picture beside them.
   */
  nearExposureFar: 0.5,
  /** The near ground overlaps the hole by one line of its far grid. */
  overlapM: 48,
  /** Depth of the wall hanging from the near ground's edge. */
  skirtM: 120,
  /** Beyond it the near scene is left out and the hole closes. */
  hideNearM: 100_000,
  /**
   * Under this height over the sea no cloud lies between the camera and the
   * near scene, which is then drawn over them: their depth holds no trees.
   */
  cloudsAboveM: 2000,
  /** The clouds' shadow is whole from this height over the sea. */
  shadowWholeFromM: 4000,
  minNearM: 0.5,
  centreFromM: 1e6,
  centreToM: 1e7,
});

const EARTH_RADIUS_M = 6_378_137;
/** The air and the mountains beyond the horizon still belong to the view. */
const BEYOND_HORIZON_M = 300_000;

/** How far `x` is on the way, 0 to 1, eased at both ends. */
function eased(from: number, to: number, x: number): number {
  return smoothstep(Math.min(1, Math.max(0, (x - from) / (to - from))));
}

/** Whether the globe should draw, with a gap between going out and back. */
export function wantsGlobe(
  mode: WorldMode,
  distanceM: number,
  drawn: boolean,
): boolean {
  if (mode === "on") return true;
  return distanceM > (drawn ? WORLD_HAND_OVER.backM : WORLD_HAND_OVER.outM);
}

/** 0 with the city's look, 1 with the globe's. */
export function handOverShare(distanceM: number): number {
  return eased(WORLD_HAND_OVER.blendFromM, WORLD_HAND_OVER.blendToM, distanceM);
}

/** A value that goes from the city's to the globe's between 2 and 4 km. */
export function handedOver(
  distanceM: number,
  city: number,
  globe: number,
): number {
  return city + (globe - city) * handOverShare(distanceM);
}

/**
 * The camera's clip range for its height over the ground. The near plane
 * stays at a hundredth of it, so a tower beside the camera is not cut.
 */
export function clipRangeM(heightM: number): { near: number; far: number } {
  const h = Math.max(0, heightM);
  return {
    near: Math.max(WORLD_HAND_OVER.minNearM, 0.01 * h),
    far: 1.1 * (Math.sqrt(2 * EARTH_RADIUS_M * h + h * h) + BEYOND_HORIZON_M),
  };
}

/** Half the width of the hole in the globe's terrain. */
export function holeHalfM(nearExtentM: number): number {
  return nearExtentM - WORLD_HAND_OVER.overlapM;
}

/** 0 looking at the place, 1 at the Earth's centre (the whole Earth). */
export function lookAtCentreShare(distanceM: number): number {
  const { centreFromM, centreToM } = WORLD_HAND_OVER;
  return eased(
    Math.log(centreFromM),
    Math.log(centreToM),
    Math.log(Math.max(1, distanceM)),
  );
}

export function nearSceneShown(distanceM: number): boolean {
  return distanceM <= WORLD_HAND_OVER.hideNearM;
}

/** Whether the near scene is drawn after the clouds: see `cloudsAboveM`. */
export function nearOverClouds(altitudeM: number): boolean {
  return altitudeM < WORLD_HAND_OVER.cloudsAboveM;
}

/**
 * The clouds' shadow, 0 to 1: none where the near scene is drawn over the
 * clouds and cannot take it, so that its brightness does not jump there.
 */
export function cloudShadowShare(altitudeM: number): number {
  const { cloudsAboveM, shadowWholeFromM } = WORLD_HAND_OVER;
  return eased(cloudsAboveM, shadowWholeFromM, altitudeM);
}

/** The hands-off run: out, a hold at the farthest point, back. */
export interface ZoomRun {
  readonly seconds: number;
  readonly fromM: number;
  readonly toM: number;
}

const HOLD_SHARE = 0.1;

/** The camera's distance `atS` seconds into the run, by equal factors. */
export function zoomRunDistanceM(run: ZoomRun, atS: number): number {
  const t = Math.min(1, Math.max(0, atS / run.seconds));
  const leg = (1 - HOLD_SHARE) / 2;
  const share = t < leg ? t / leg : t > 1 - leg ? (1 - t) / leg : 1;
  return run.fromM * (run.toM / run.fromM) ** share;
}

/** When the way out reaches `distanceM`: {@link zoomRunDistanceM} inverted. */
export function zoomRunReachesAtS(run: ZoomRun, distanceM: number): number {
  const share = Math.log(distanceM / run.fromM) / Math.log(run.toM / run.fromM);
  return ((1 - HOLD_SHARE) / 2) * run.seconds * Math.min(1, Math.max(0, share));
}

/** What the skirt reads of the near ground's heights. */
export interface SkirtSource {
  readonly side: number;
  /** The grid lines, metres from the centre, west to east, south to north. */
  readonly lines: ArrayLike<number>;
  /** Rows from south to north. */
  readonly heights: ArrayLike<number>;
  readonly datum: number;
}

/**
 * A wall hanging from the near ground's edge, in the ground plane's own axes
 * (x east, y north, z up over the datum). It covers the steps between the
 * two grounds, seen from outside and from inside.
 */
export function skirtPositions(
  source: SkirtSource,
  depthM: number,
): { positions: Float32Array; index: Uint32Array } {
  const { side, lines, heights, datum } = source;
  const last = side - 1;
  const round: (readonly [row: number, col: number])[] = [];
  for (let i = 0; i < last; i += 1) round.push([0, i]);
  for (let i = 0; i < last; i += 1) round.push([i, last]);
  for (let i = last; i > 0; i -= 1) round.push([last, i]);
  for (let i = last; i > 0; i -= 1) round.push([i, 0]);
  const positions = new Float32Array(round.length * 6);
  const index = new Uint32Array(round.length * 6);
  round.forEach(([row, col], i) => {
    const top = heights[row * side + col]! - datum;
    positions.set(
      [lines[col]!, lines[row]!, top, lines[col]!, lines[row]!, top - depthM],
      i * 6,
    );
    const a = i * 2;
    const b = ((i + 1) % round.length) * 2;
    index.set([a, a + 1, b, a + 1, b + 1, b], i * 6);
  });
  return { positions, index };
}
