/**
 * The numbers of the zoom from the city to the globe (`?world`):
 * when the globe draws, how the camera's lens and clip range change on the
 * way, how wide the hole in the globe's terrain is, and the hands-off run's
 * distances. Pure: no scene, no clock.
 *
 * @see world-hand-over.ts.md
 */
import { smoothstep } from "./easing.js";

export type WorldMode = "zoom" | "on";

/**
 * How much of the world a globe frame shows: 0 the globe's own picture
 * (sky, sea and land without heights, clouds), 1 with the land's relief,
 * 2 with the city in it.
 */
export type WorldLevel = 0 | 1 | 2;

export const WORLD_HAND_OVER = Object.freeze({
  /** Camera to target, metres: beyond it the globe is loaded and drawn. */
  outM: 2000,
  /** On the way back, under it the city draws alone again. */
  backM: 1500,
  /** The looks blend between these two distances. */
  blendFromM: 2000,
  blendToM: 4000,
  globeFovDeg: 50,
  /** The near ground overlaps the hole by one line of its far grid. */
  overlapM: 48,
  /** Depth of the wall hanging from the near ground's edge. */
  skirtM: 120,
  /**
   * Beyond it the near scene is left out and the hole closes: it has gone over
   * into the land around by then (`WORLD_GROUND.paintToM`).
   */
  hideNearM: 32_000,
  /**
   * Under this height over the ground the clouds are no veil over the near
   * scene, which is then drawn over them: their depth holds no trees.
   */
  cloudsAboveM: 2000,
  /** The globe's cloud shadow is whole from this height over the ground. */
  shadowWholeFromM: 4000,
  /** Under this height the globe's relief is worth loading. */
  reliefFromM: 2_000_000,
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

/**
 * Whether the page's link shows the globe for certain, so that it loads at
 * once and comes before the city. With the browser's data saver on only `on`
 * does: it shows no city alone, so waiting would save nothing.
 */
export function globeIsSure(link: {
  readonly mode: WorldMode;
  readonly runSeconds: number | undefined;
  readonly standAtM: number | undefined;
  readonly savesData: boolean;
}): boolean {
  if (link.mode === "on") return true;
  if (link.savesData) return false;
  return (
    link.runSeconds !== undefined || (link.standAtM ?? 0) > WORLD_HAND_OVER.outM
  );
}

/**
 * Whether a page that opens this near its place shows the city before the
 * globe: with `zoom` the city is the whole view there. `on` never shows the
 * city alone.
 */
export function cityComesFirst(mode: WorldMode, distanceM: number): boolean {
  return mode === "zoom" && distanceM <= WORLD_HAND_OVER.backM;
}

/**
 * The level a globe that comes before the city starts with. From far out
 * the globe's own picture is the whole view. Near the ground it is one
 * blurred colour at the wrong height, so there the land comes with it.
 */
export function firstLevel(distanceM: number): WorldLevel {
  return distanceM > WORLD_HAND_OVER.blendToM ? 0 : 1;
}

/** What of the world has loaded, for {@link nextLevel}, {@link globeReady}. */
export interface WorldLoaded {
  /** The globe's coarsest pictures cover the view. */
  readonly baseIn: boolean;
  /** The land around the place has loaded. */
  readonly landIn: boolean;
  /** And has taken the pixels it is meant to have. */
  readonly landDrawn: boolean;
}

/**
 * The level to go to from the one shown; the same one: nothing to add yet.
 * The city comes only into land that is drawn, or it would float over the
 * bare globe; `late` (the longest wait is over) shows it all the same.
 */
export function nextLevel(
  level: WorldLevel,
  now: WorldLoaded & {
    readonly distanceM: number;
    readonly cityIn: boolean;
    readonly late: boolean;
  },
): WorldLevel {
  if (level === 2) return 2;
  const cityWanted = now.cityIn && nearSceneShown(now.distanceM);
  if (cityWanted && (now.late || (level === 1 && now.landDrawn))) return 2;
  return level === 0 && now.landIn ? 1 : level;
}

/**
 * Whether a globe at `level` can be shown without a hole. `skyPending`: the
 * ground sky's tables are being drawn again, over a few frames.
 */
export function globeReady(
  level: WorldLevel,
  now: WorldLoaded & { readonly skyPending: boolean },
): boolean {
  if (now.skyPending) return false;
  return level === 0 ? now.baseIn : now.landIn && now.landDrawn;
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

/**
 * Whether the near scene is drawn after the clouds: see `cloudsAboveM`.
 * `altitudeM` over the sea, with or without the city's shadows.
 */
export function nearOverClouds(altitudeM: number): boolean {
  return altitudeM < WORLD_HAND_OVER.cloudsAboveM;
}

/**
 * How much of their shadow the city's clouds and the globe's cast, each 0 to
 * 1 and together 1, for the camera's height from `cloudShadowHeightM`. The
 * globe's is none where the near scene is drawn over its clouds and cannot
 * take it, so that the brightness does not jump there (over the ground too:
 * `cloudShadowHeightM` counts a ground below the sea from the sea, so it is
 * never the larger).
 */
export function cloudShadowShares(heightM: number): {
  readonly city: number;
  readonly globe: number;
} {
  const { cloudsAboveM, shadowWholeFromM } = WORLD_HAND_OVER;
  const globe = eased(cloudsAboveM, shadowWholeFromM, heightM);
  return { city: 1 - globe, globe };
}

/**
 * The height the shadow shares go by: over the place's ground while the city
 * casts shadows of its own, over the sea without them (the old heights, so
 * the page stays as it was). The sea would put a place 3400 m high above the
 * hand-over while its streets fill the view. A ground below the sea counts
 * from the sea, so the height is never above the one over the sea: the globe
 * casts nothing while the near scene is drawn over its clouds.
 */
export function cloudShadowHeightM(
  altitudeM: number,
  groundM: number,
  cityShadows: boolean,
): number {
  return cityShadows ? altitudeM - Math.max(groundM, 0) : altitudeM;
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
 * two grounds, seen from outside and from inside. `tops`: the wall's upper
 * edge above each vertex, whose colour the whole wall has.
 */
export function skirtPositions(
  source: SkirtSource,
  depthM: number,
): { positions: Float32Array; tops: Float32Array; index: Uint32Array } {
  const { side, lines, heights, datum } = source;
  const last = side - 1;
  const round: (readonly [row: number, col: number])[] = [];
  for (let i = 0; i < last; i += 1) round.push([0, i]);
  for (let i = 0; i < last; i += 1) round.push([i, last]);
  for (let i = last; i > 0; i -= 1) round.push([last, i]);
  for (let i = last; i > 0; i -= 1) round.push([i, 0]);
  const positions = new Float32Array(round.length * 6);
  const tops = new Float32Array(round.length * 2);
  const index = new Uint32Array(round.length * 6);
  round.forEach(([row, col], i) => {
    const top = heights[row * side + col]! - datum;
    positions.set(
      [lines[col]!, lines[row]!, top, lines[col]!, lines[row]!, top - depthM],
      i * 6,
    );
    tops.set([top, top], i * 2);
    const a = i * 2;
    const b = ((i + 1) % round.length) * 2;
    index.set([a, a + 1, b, a + 1, b + 1, b], i * 6);
  });
  return { positions, tops, index };
}
