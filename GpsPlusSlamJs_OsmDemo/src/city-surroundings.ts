/**
 * The land around the drawn city, two trials behind a link's keys and off
 * without them: a low haze that begins where the loaded cells end
 * (`cityhaze=`) and a town's colours for the far land where the houses reach
 * that edge (`fartown=`). Both read one small map of the edge
 * (`city-edge.ts`), on the demo's ground and on the globe's tiles.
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
import type { GroundBase } from "./ground-base.js";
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
/** Both leave as the camera rises between these heights, metres. */
const LEAVES = Object.freeze({ fromM: 3000, toM: 12_000 });

/** The strengths of the two trials, 0 for off. */
export interface SurroundingsChoice {
  readonly haze: number;
  readonly town: number;
}

/** `cityhaze=` (up to 4) and `fartown=` (up to 1); undefined with neither. */
export function surroundingsAtBoot(
  search: string,
): SurroundingsChoice | undefined {
  const params = new URLSearchParams(search);
  const strength = (text: string | null, max: number) => {
    const value = Number(text ?? 0);
    return value > 0 ? Math.min(max, value) : 0;
  };
  const haze = strength(params.get("cityhaze"), MAX_HAZE);
  const town = strength(params.get("fartown"), 1);
  return haze === 0 && town === 0 ? undefined : { haze, town };
}

/** How much of both is drawn from a height over the city. */
export function surroundingsShareAt(heightM: number): number {
  const { fromM, toM } = LEAVES;
  const way = Math.log(Math.max(heightM, 1) / fromM) / Math.log(toM / fromM);
  return 1 - smoothstep(Math.min(1, Math.max(0, way)));
}

/**
 * The far town: blocks of 90 by 70 m between streets, turned by the district,
 * each with a roof tone of its own and some of them green. Where a pixel
 * covers a block only their mean is left. It frays out with the distance.
 */
const TOWN = `
uniform vec3 surroundTown;
uniform float surroundTownShare;
float surroundHash( vec2 at ) {
  vec3 p = fract( vec3( at.xyx ) * 0.1031 );
  p += dot( p, p.yzx + 33.33 );
  return fract( ( p.x + p.y ) * p.z );
}
float surroundNoise( vec2 at ) {
  vec2 from = floor( at );
  vec2 way = smoothstep( 0.0, 1.0, at - from );
  return mix(
    mix( surroundHash( from ), surroundHash( from + vec2( 1.0, 0.0 ) ), way.x ),
    mix( surroundHash( from + vec2( 0.0, 1.0 ) ), surroundHash( from + 1.0 ), way.x ), way.y );
}
vec3 surroundTownOver( vec3 land, vec2 at ) {
  float beyond = atmLayerBeyond( at );
  if ( surroundTownShare <= 0.0 || beyond <= 0.0 ) return land;
  vec2 place = clamp( ( at - atmLayerSquare.xy ) / ( 2.0 * atmLayerSquare.z ) + 0.5, 0.0, 1.0 );
  float town = texture2D( atmLayerMap, place ).g;
  float fray = town * ( 1.0 - beyond / 11000.0 ) + 0.5 * surroundNoise( at / 700.0 ) - 0.35;
  float share = surroundTownShare * town * smoothstep( 0.0, 0.25, fray ) * smoothstep( 0.0, 120.0, beyond );
  float turn = 1.5708 * surroundHash( floor( at / 1100.0 ) );
  mat2 turned = mat2( cos( turn ), sin( turn ), -sin( turn ), cos( turn ) );
  vec2 grid = turned * at;
  vec2 size = vec2( 90.0, 70.0 );
  vec2 block = floor( grid / size );
  vec2 rim = ( 0.5 - abs( fract( grid / size ) - 0.5 ) ) * size;
  float seen = length( fwidth( at ) );
  float street = 1.0 - smoothstep( 5.0, 9.0 + seen, min( rim.x, rim.y ) );
  float tone = surroundHash( block );
  vec3 roof = tone > 0.82 ? mix( land, surroundTown, 0.25 ) : surroundTown * ( 0.62 + 0.55 * tone );
  vec3 detail = mix( roof, surroundTown * 1.1, street );
  vec3 colour = mix( detail, surroundTown * 0.9, smoothstep( 25.0, 90.0, seen ) );
  // Quarters lighter and darker than others, and parks: what is left of a town
  // where a block is smaller than a pixel. A park is made of whole blocks, so
  // its edge has corners, until they are too small to see.
  colour *= 0.82 + 0.36 * surroundNoise( at / 260.0 );
  vec2 middle = ( ( block + 0.5 ) * size ) * turned;
  vec2 parkAt = mix( middle, at, smoothstep( 25.0, 90.0, seen ) );
  share *= 1.0 - 0.85 * smoothstep( 0.64, 0.7, surroundNoise( parkAt / 230.0 + 31.0 ) );
  return mix( land, colour, share );
}`;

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

const PAINT = `
vec3 surroundAt = ( atmLayerFrom * vec4( cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz, 1.0 ) ).xyz;
diffuseColor.rgb = mix( diffuseColor.rgb, surroundTownOver( diffuseColor.rgb, surroundAt.xz ), surroundLand );`;

/** What the surroundings follow, once a frame. */
interface SurroundingsFrame {
  /** The camera's height over the city's ground, metres. */
  readonly heightM: number;
  /** The ground's neutral colour, sRGB 0xRRGGBB: the town follows its light. */
  readonly neutral: number;
}

/** The globe divides a colour by the gain, the city's ground takes the lift. */
type GroundLight = Pick<GroundBase, "gain" | "lift">;

export interface CitySurroundings {
  /** The haze's layer for the demo's own scene. */
  readonly near: HazeGroundLayer;
  /** And for the globe's, in the globe's world. */
  readonly globe: HazeGroundLayer;
  /** The city as it is drawn, in the scene's frame. */
  setCity(city: PlacedCity, frame: EnuFrame): void;
  /** No city is drawn any more: both are off until the next one. */
  clear(): void;
  follow(frame: SurroundingsFrame): void;
  /**
   * The globe's side for this frame: its light over the city's in two parts,
   * per channel, as the ground has them (`ground-base.ts`), and the matrix from
   * its world to the demo's scene.
   */
  matchGlobe(light: GroundLight, nearFromWorld: THREE.Matrix4): void;
  /** Patches the ground's lit material, for good; before the haze does. */
  paintGround(material: THREE.MeshStandardMaterial): void;
  /** A tile set's `load-model` listener, after those that give materials. */
  readonly onTile: (event: unknown) => void;
  dispose(): void;
}

/**
 * A town's mean colour beside a neutral ground: greyer, warmer, and as light as
 * drawn roofs and streets are together, seen from above.
 */
function townColour(neutral: number, into: THREE.Vector3): void {
  const { r, g, b } = new THREE.Color(neutral);
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const grey = (c: number) => c + (light - c) * 0.75;
  into.set(grey(r) * 1.45, grey(g) * 1.3, grey(b) * 1.2);
}

/** The trials at their strengths; nothing is drawn until a cell is there. */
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
  const share = { value: 0 };
  /** The town's colour in the city's own light. */
  const town = new THREE.Vector3();
  const nearTown = { value: new THREE.Vector3() };
  const globeTown = { value: new THREE.Vector3() };
  let drawn: readonly unknown[] = [];
  let hasCity = false;
  const patched = new WeakSet<THREE.Material>();

  const patch = (
    material: THREE.Material,
    layer: HazeGroundLayer,
    colour: { readonly value: THREE.Vector3 },
    land: string,
    name: string,
  ) => {
    const where = `city surroundings (${name}): the fragment shader`;
    chainShaderPatch(
      material,
      (shader) => {
        Object.assign(shader.uniforms, layer.uniforms, {
          surroundTown: colour,
          surroundTownShare: share,
        });
        shader.fragmentShader = insertAfterAnchor(
          insertAfterAnchor(
            shader.fragmentShader,
            // After the fog's declarations, where the haze has the edge's map.
            "#include <clipping_planes_pars_fragment>",
            `\n#define ATM_HAZE_LAND surroundLand${TOWN}`,
            where,
          ),
          "#include <alphatest_fragment>",
          land + PAINT,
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
    follow({ heightM, neutral }) {
      const seen = hasCity ? surroundingsShareAt(heightM) : 0;
      share.value = choice.town * seen;
      const densityPerM = CITY_HAZE.densityPerM * choice.haze * seen;
      for (const layer of [near, globe]) {
        layer.setAir({ ...CITY_HAZE, densityPerM });
      }
      townColour(neutral, town);
      nearTown.value.copy(town);
    },
    matchGlobe({ gain, lift }, nearFromWorld) {
      globeTown.value.copy(town).divide(gain);
      nearTown.value.copy(town).multiply(lift);
      globe.uniforms.atmLayerFrom.value.copy(nearFromWorld);
    },
    paintGround(material) {
      patch(material, near, nearTown, GROUND_LAND, "ground");
    },
    onTile(event) {
      const { scene } = event as { scene?: THREE.Object3D };
      scene?.traverse((o) => {
        const { material } = o as Partial<THREE.Mesh>;
        for (const m of material === undefined ? [] : [material].flat()) {
          if (patched.has(m)) continue;
          patched.add(m);
          patch(m, globe, globeTown, TILE_LAND, "tile");
        }
      });
    },
    dispose() {
      map.dispose();
    },
  };
}
