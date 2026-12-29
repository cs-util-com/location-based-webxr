/**
 * The land around the drawn city, a trial behind a link's key and off without
 * it: a low haze that begins where the loaded cells end (`cityhaze=`). It reads
 * a small map of that edge (`city-edge.ts`), on the demo's ground and on the
 * globe's tiles.
 *
 * @see city-surroundings.ts.md
 */
import {
  chainShaderPatch,
  insertAfterAnchor,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import {
  createHazeGroundLayer,
  type HazeGroundLayer,
} from "gps-plus-slam-app-framework/visualization/atmosphere/haze-ground-layer";
import { cellToBoundary, isValidCell } from "h3-js";
import type { EnuFrame } from "osm-h3";
import * as THREE from "three";

import { cityEdgeMap, EDGE_MAP_CELLS, type EdgePart } from "./city-edge.js";
import { smoothstep } from "./easing.js";
import type { PlacedCity } from "./held-city.js";
import { lngDelta } from "./lng-delta.js";

/** The haze at strength 1: a kilometre of it hides four fifths. */
export const CITY_HAZE = Object.freeze({
  densityPerM: 1 / 600,
  heightM: 80,
  softM: 300,
});
/** The strengths a link may ask for. */
const MAX_HAZE = 4;
/** It leaves as the camera rises between these heights, metres. */
const LEAVES = Object.freeze({ fromM: 3000, toM: 12_000 });

/** The strength of the trial, above 0. */
export interface SurroundingsChoice {
  readonly haze: number;
}

/** `cityhaze=` (up to 4); undefined without it. */
export function surroundingsAtBoot(
  search: string,
): SurroundingsChoice | undefined {
  const haze = Number(new URLSearchParams(search).get("cityhaze") ?? 0);
  return haze > 0 ? { haze: Math.min(MAX_HAZE, haze) } : undefined;
}

/** How much of it is drawn from a height over the city. */
export function surroundingsShareAt(heightM: number): number {
  const { fromM, toM } = LEAVES;
  const way = Math.log(Math.max(heightM, 1) / fromM) / Math.log(toM / fromM);
  return 1 - smoothstep(Math.min(1, Math.max(0, way)));
}

/** On the demo's ground: the painted map's water, then the heights'. */
const GROUND_LAND = `
float surroundLand = 1.0;
#ifdef GROUND_TINT
surroundLand = mix( 1.0, groundLand, groundInside );
#endif
#ifdef GROUND_BASE
if ( baseOn <= 0.0 ) groundBaseHere( 0.0 );
surroundLand = min( surroundLand, 1.0 - groundBaseWater );
#endif`;

const TILE_LAND = `
float surroundLand = globeLand;`;

/** What the surroundings follow, once a frame. */
interface SurroundingsFrame {
  /** The camera's height over the city's ground, metres. */
  readonly heightM: number;
}

export interface CitySurroundings {
  /** The haze's layer for the demo's own scene. */
  readonly near: HazeGroundLayer;
  /** And for the globe's, in the globe's world. */
  readonly globe: HazeGroundLayer;
  /** The city as it is drawn, in the scene's frame. */
  setCity(city: PlacedCity, frame: EnuFrame): void;
  /** No city is drawn any more: it is off until the next one. */
  clear(): void;
  follow(frame: SurroundingsFrame): void;
  /** The globe's side for this frame: from its world to the demo's scene. */
  matchGlobe(nearFromWorld: THREE.Matrix4): void;
  /** Patches the ground's lit material, for good; before the haze does. */
  paintGround(material: THREE.MeshStandardMaterial): void;
  /** A tile set's `load-model` listener, after those that give materials. */
  readonly onTile: (event: unknown) => void;
  dispose(): void;
}

/** The trial at its strength; nothing is drawn until a cell is there. */
export function createCitySurroundings(
  choice: SurroundingsChoice,
): CitySurroundings {
  const texels = new Uint16Array(EDGE_MAP_CELLS * EDGE_MAP_CELLS * 2);
  const map = new THREE.DataTexture(
    texels,
    EDGE_MAP_CELLS,
    EDGE_MAP_CELLS,
    THREE.RGFormat,
    THREE.HalfFloatType,
  );
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const near = createHazeGroundLayer(map);
  const globe = createHazeGroundLayer(map);
  let drawn: readonly unknown[] = [];
  let hasCity = false;
  const patched = new WeakSet<THREE.Material>();

  const patch = (
    material: THREE.Material,
    layer: HazeGroundLayer,
    land: string,
    name: string,
  ) => {
    const where = `city surroundings (${name}): the fragment shader`;
    chainShaderPatch(
      material,
      (shader) => {
        Object.assign(shader.uniforms, layer.uniforms);
        shader.fragmentShader = insertAfterAnchor(
          insertAfterAnchor(
            shader.fragmentShader,
            "#include <clipping_planes_pars_fragment>",
            "\n#define ATM_HAZE_LAND surroundLand",
            where,
          ),
          "#include <alphatest_fragment>",
          land,
          where,
        );
      },
      `city-surroundings-${name}`,
    );
  };

  return {
    near,
    globe,
    setCity(city, frame) {
      const now = [
        frame.origin.lat,
        frame.origin.lng,
        ...city.parts.map(({ part }) => part),
      ];
      if (now.length === drawn.length && now.every((v, i) => v === drawn[i])) {
        return;
      }
      // Off, and not taken for drawn, should the edge below fail.
      drawn = [];
      hasCity = false;
      const { lng: originLng } = frame.origin;
      const edge = cityEdgeMap(
        city.parts.map(({ part, shift }): EdgePart => ({
          outline: isValidCell(part.cell)
            ? cellToBoundary(part.cell).map(([lat, lng]) => {
                // A cell on the antimeridian has corners on both sides of it.
                const nearLng = originLng + lngDelta(lng, originLng);
                const { x, y } = frame.toEnu({ lat, lng: nearLng });
                return { x, z: -y };
              })
            : [],
          houses: part.buildings.map(({ mesh }) => mesh.positions),
          shift: { x: shift.x, z: -shift.y },
        })),
      );
      drawn = now;
      if (edge === undefined) return;
      hasCity = true;
      for (const layer of [near, globe])
        layer.setSquare(edge.centre, edge.halfM);
      edge.data.forEach((value, i) => {
        texels[i] = THREE.DataUtils.toHalfFloat(value);
      });
      map.needsUpdate = true;
    },
    clear() {
      drawn = [];
      hasCity = false;
    },
    follow({ heightM }) {
      const seen = hasCity ? surroundingsShareAt(heightM) : 0;
      const densityPerM = CITY_HAZE.densityPerM * choice.haze * seen;
      for (const layer of [near, globe]) {
        layer.setAir({ ...CITY_HAZE, densityPerM });
      }
    },
    matchGlobe(nearFromWorld) {
      globe.uniforms.atmLayerFrom.value.copy(nearFromWorld);
    },
    paintGround(material) {
      patch(material, near, GROUND_LAND, "ground");
    },
    onTile(event) {
      const { scene } = event as { scene?: THREE.Object3D };
      scene?.traverse((o) => {
        const { material } = o as Partial<THREE.Mesh>;
        for (const m of material === undefined ? [] : [material].flat()) {
          if (patched.has(m)) continue;
          patched.add(m);
          patch(m, globe, TILE_LAND, "tile");
        }
      });
    },
    dispose() {
      map.dispose();
    },
  };
}
