/**
 * How the ground's colours change with the camera's distance while the globe
 * stands around the city: the base colour city and globe share, and
 * the weight of the painted map and the houses. Pure numbers; `ground-base.ts`
 * and `world-globe.ts` draw them.
 *
 * @see world-ground.ts.md
 */
import { smoothstep } from "./easing.js";

export const WORLD_GROUND = Object.freeze({
  /**
   * The base under the map goes from the city's neutral to the satellite
   * picture in the map's colours, as the land around has it at any distance.
   */
  baseFromM: 2000,
  baseToM: 8000,
  /** The picture's water is there as soon as the globe is, as on the globe. */
  seaToM: 2000,
  /** The painted map and the houses go over into that base. */
  paintFromM: 10_000,
  paintToM: 30_000,
  /** And the map's colours into the picture as it is, all over the Earth. */
  pictureFromM: 60_000,
  pictureToM: 600_000,
  /**
   * The painted map's soft edge: the street's width, then the far one, reached
   * late enough that the edge grows evenly on the way out.
   */
  edgeFromM: 1500,
  edgeToM: 16_000,
  edgeNearM: 40,
  edgeFarM: 4500,
  /** The painted map says what is water up to here from its edge. */
  edgeWaterM: 600,
  /**
   * The globe's light over the city's, at least and at most: the rest of it
   * lights the city's ground up (`liftFromM`).
   */
  gainMin: 0.5,
  gainMax: 20,
  /** The whole ratio's guard, against a sky without any light. */
  ratioMax: 10_000,
  /**
   * At a low sun the globe's light can be far over `gainMax` times the city's.
   * The city keeps its own dusk near by and takes the globe's light in the
   * rest of the way out; the land around has the same light at each distance.
   */
  liftFromM: 2000,
  liftToM: 8000,
  /** The land around leaves the neutral here, metres from the city. */
  returnFromM: 2500,
  returnToM: 12_000,
});

/** The ground's colours at one camera distance. */
export interface WorldGround {
  /** 0 the city's neutral, 1 what the satellite sees: land, then water. */
  readonly landMix: number;
  readonly seaMix: number;
  /** The satellite's land: 0 in the map's colours, 1 as it is. */
  readonly picture: number;
  /** The weight of the painted map, and of the houses' own colours. */
  readonly paint: number;
  /** The painted map's soft edge, metres. */
  readonly edgeM: number;
  /** How much of the globe's light over `gainMax` the city has taken. */
  readonly lift: number;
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
    picture: share(g.pictureFromM, g.pictureToM, distanceM),
    lift: share(g.liftFromM, g.liftToM, distanceM),
    paint: 1 - share(g.paintFromM, g.paintToM, distanceM),
    edgeM: between(
      g.edgeNearM,
      g.edgeFarM,
      share(g.edgeFromM, g.edgeToM, distanceM),
    ),
  };
}
