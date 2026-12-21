/**
 * How the ground's colours and the light change with the camera's distance
 * while the globe stands around the city (`?world`, a trial): the base colour
 * city and globe share, the weight of the painted map, and the brightness
 * steps of `?worldlight`. Pure numbers; `ground-base.ts` draws them.
 *
 * @see world-ground.ts.md
 */
import { smoothstep } from "./easing.js";
import type { WorldLight } from "./world-hand-over.js";

export const WORLD_GROUND = Object.freeze({
  /** The base colour goes from the city's neutral to the satellite picture. */
  baseFromM: 2000,
  baseToM: 15_000,
  /** The picture's water is there as soon as the globe is, as on the globe. */
  seaToM: 2000,
  /** The painted land fades, the painted water later and further out. */
  paintFromM: 3000,
  paintToM: 15_000,
  paintSeaFromM: 10_000,
  paintSeaToM: 30_000,
  /**
   * The painted map's soft edge: the street's width, then the far one, reached
   * late enough that the edge grows evenly on the way out.
   */
  edgeFromM: 1500,
  edgeToM: 8000,
  edgeNearM: 40,
  edgeFarM: 2000,
  /**
   * The city's light and exposure show a colour this much darker than the
   * globe's: its satellite picture is lifted by it, the globe's neutral cut.
   */
  satelliteGain: 2.2,
  /** On the globe the land returns to its own picture, metres from the city. */
  returnFromM: 8000,
  returnToM: 45_000,
});

/** City and globe are brighter together between these distances. */
const WORLD_BRIGHTNESS = Object.freeze({
  riseFromM: 8000,
  riseToM: 15_000,
  fallFromM: 30_000,
  fallToM: 60_000,
  steps: Object.freeze({ 1: 1, 2: 1.5, 3: 2.2 }) satisfies Readonly<
    Record<WorldLight, number>
  >,
});

/** The ground's colours at one camera distance. */
export interface WorldGround {
  /** 0 the city's neutral, 1 the satellite picture: land, then water. */
  readonly landMix: number;
  readonly seaMix: number;
  /** The painted map's weight: the land's classes, then the water. */
  readonly paint: number;
  readonly paintSea: number;
  /** The painted map's soft edge, metres. */
  readonly edgeM: number;
}

/** How far `x` is from `from` to `to` by equal factors, eased, 0 to 1. */
function share(from: number, to: number, x: number): number {
  const way = Math.log(Math.max(x, 1) / from) / Math.log(to / from);
  return smoothstep(Math.min(1, Math.max(0, way)));
}

const between = (a: number, b: number, t: number) => a + (b - a) * t;

export function worldGroundAt(distanceM: number): WorldGround {
  const g = WORLD_GROUND;
  return {
    landMix: share(g.baseFromM, g.baseToM, distanceM),
    seaMix: share(g.edgeFromM, g.seaToM, distanceM),
    paint: 1 - share(g.paintFromM, g.paintToM, distanceM),
    paintSea: 1 - share(g.paintSeaFromM, g.paintSeaToM, distanceM),
    edgeM: between(
      g.edgeNearM,
      g.edgeFarM,
      share(g.edgeFromM, g.edgeToM, distanceM),
    ),
  };
}

/** The factor on both exposures for a brightness step at a distance. */
export function worldBrightnessAt(
  light: WorldLight,
  distanceM: number,
): number {
  const b = WORLD_BRIGHTNESS;
  const weight =
    share(b.riseFromM, b.riseToM, distanceM) -
    share(b.fallFromM, b.fallToM, distanceM);
  return 1 + (b.steps[light] - 1) * weight;
}
