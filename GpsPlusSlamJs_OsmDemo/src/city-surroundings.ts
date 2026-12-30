/**
 * The land around the drawn city, a trial behind a link's key and off without
 * it: a low haze that begins where the loaded cells end (`cityhaze=`). It reads
 * a small map of that edge (`city-edge.ts`), on the demo's ground and on the
 * globe's tiles. A number is the plain haze's strength, a letter one of the
 * looks (`haze-looks.ts`).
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
import { createHazeLand, type LandHeight } from "./haze-land.js";
import {
  HAZE_LOOKS,
  hazeCoverAt,
  hazeLight,
  type HazeLookKey,
  hazeMixOf,
} from "./haze-looks.js";
import { createHazeNoise } from "./haze-noise.js";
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

/** The plain haze's strength, above 0, or a look. */
export interface SurroundingsChoice {
  readonly haze: number | HazeLookKey;
}

/** `cityhaze=` (up to 4, or a look's key); undefined without it. */
export function surroundingsAtBoot(
  search: string,
): SurroundingsChoice | undefined {
  const asked = new URLSearchParams(search).get("cityhaze") ?? "";
  if (Object.hasOwn(HAZE_LOOKS, asked)) return { haze: asked as HazeLookKey };
  const haze = Number(asked);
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
  /** The light of now, for a look: read only then. */
  readonly light: () => SurroundingsLight;
}

/** The city's light, scene-linear, in the city's exposure. */
export interface SurroundingsLight {
  /** What a white level surface shines back. */
  readonly level: THREE.Vector3;
  /** What one that faces the sun gets from it alone. */
  readonly sun: THREE.Vector3;
  /** The part of the sun's direction that points up. */
  readonly sunUp: number;
  /** And the part that points east: positive in the morning. */
  readonly sunEast: number;
}

/** The globe's side, for one of its frames. */
interface SurroundingsGlobe {
  readonly nearFromWorld: THREE.Matrix4;
  /** What the city's ground is lit up by there (`GroundBase.lift`). */
  readonly lift: THREE.Vector3;
  /** The city's exposure over the globe's. */
  readonly exposureRatio: number;
  /** The drawn land's height over the city's y = 0. */
  readonly height: LandHeight;
  /** How much of the far relief is drawn, 0 to 1. */
  readonly landDrawn: number;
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
  /** Moves the fog on to a shown frame's time, ms; it asks for no frame. */
  drift(atMs: number): void;
  /** Once a globe frame, after `follow`. */
  matchGlobe(globe: SurroundingsGlobe): void;
  /** Patches the ground's lit material, for good; before the haze does. */
  paintGround(material: THREE.MeshStandardMaterial): void;
  /** A tile set's `load-model` listener, after those that give materials. */
  readonly onTile: (event: unknown) => void;
  dispose(): void;
}

/**
 * The trial at its strength; nothing is drawn until a cell is there. `still`: no
 * drift, for a visitor who asked for less motion.
 */
export function createCitySurroundings(
  choice: SurroundingsChoice,
  { still = false }: { readonly still?: boolean } = {},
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
  const look = typeof choice.haze === "number" ? undefined : choice.haze;
  const air = look === undefined ? CITY_HAZE : HAZE_LOOKS[look].air;
  const strength = typeof choice.haze === "number" ? choice.haze : 1;
  const mix = look && hazeMixOf(look);
  const hazeLand =
    look === "b" || look === "c" || mix ? createHazeLand() : undefined;
  const hazeNoise = mix && createHazeNoise();
  const hazeMix = new THREE.Vector4();
  if (mix) hazeMix.set(mix.thinShare, mix.thinHeightM, mix.cover, mix.sizeM);
  const time = { value: 0 };
  const cityLight = new THREE.Vector3();
  const nearLight = new THREE.Vector3();
  const globeLight = new THREE.Vector3();
  const layerIn = (light: THREE.Vector3) =>
    createHazeGroundLayer(
      map,
      look && {
        name: `city-${look}`,
        glsl: HAZE_LOOKS[look].glsl,
        uniforms: {
          hazeLight: { value: light },
          hazeTime: time,
          ...(hazeNoise && {
            hazeNoise: { value: hazeNoise },
            hazeMix: { value: hazeMix },
          }),
          ...hazeLand?.uniforms,
        },
      },
    );
  const near = layerIn(nearLight);
  const globe = layerIn(globeLight);
  let drawn: readonly unknown[] = [];
  let hasCity = false;
  /** 1 without a globe: then no land is waited for. */
  let landDrawn = 1;
  let densityPerM = 0;
  const setAir = () => {
    for (const layer of [near, globe]) {
      layer.setAir({ ...air, densityPerM: densityPerM * landDrawn });
    }
  };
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
    follow({ heightM, light }) {
      const seen = hasCity ? surroundingsShareAt(heightM) : 0;
      densityPerM = air.densityPerM * strength * seen;
      setAir();
      if (look === undefined || densityPerM === 0) return;
      const now = light();
      nearLight.copy(hazeLight(now.level, now.sun, now.sunUp, cityLight));
      if (mix) hazeMix.z = hazeCoverAt(mix.cover, now);
    },
    drift(atMs) {
      if (!still) time.value = atMs / 1000;
    },
    matchGlobe(side) {
      const { nearFromWorld, lift, exposureRatio, height } = side;
      landDrawn = side.landDrawn;
      setAir();
      nearLight.copy(cityLight).multiply(lift);
      globeLight.copy(nearLight).multiplyScalar(exposureRatio);
      const { x, y } = near.uniforms.atmLayerSquare.value;
      if (hasCity) hazeLand?.follow({ x, z: y }, height);
      globe.uniforms.atmLayerFrom.value.copy(nearFromWorld);
    },
    paintGround(material) {
      patch(material, near, GROUND_LAND, "ground");
    },
    onTile(event) {
      hazeLand?.changed();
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
      hazeLand?.dispose();
      hazeNoise?.dispose();
    },
  };
}
