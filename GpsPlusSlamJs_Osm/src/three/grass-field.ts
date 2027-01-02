/**
 * Grass near the camera in one draw: upright cards on rings of fixed grids, and
 * on each card a few dozen blades that only the fragment shader knows.
 *
 * NOTHING IS PLACED ON THE PROCESSOR. Each card owns a square of ground that
 * moves with the eye in whole steps, reads there from the map of the grass
 * (`mesh/grass-cover.ts`) whether anything grows, and from the heights how high
 * the ground is. Walking therefore costs a few numbers a frame and no buffer.
 *
 * @see grass-field.ts.md
 */

import * as THREE from "three";

import type { HeightfieldData } from "../elevation/heightfield.js";
import { gridOffsets } from "../elevation/heightfield.js";
import {
  GRASS_CLEARANCE_STEP_M,
  GRASS_SLOTS,
  type GrassCover,
} from "../mesh/grass-cover.js";
import type { GroundTint } from "../mesh/ground-tint.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/** One ring of cards. */
export interface GrassRing {
  /** Metres between two cards. */
  readonly stepM: number;
  /** The width of a card, metres: more than a step, so cards overlap. */
  readonly widthM: number;
  /** From here on a card of the ring is gone, metres from the eye. */
  readonly reachM: number;
}

/**
 * Each ring twice as coarse as the one inside it and seen twice as far, so a
 * card is about as large in the picture wherever it stands. The inner rings lie
 * ON the outer ones: what ends at a ring's reach is only its own share.
 */
export const GRASS_RINGS: readonly GrassRing[] = Object.freeze([
  { stepM: 0.3125, widthM: 0.46, reachM: 7.5 },
  { stepM: 0.625, widthM: 0.9, reachM: 17 },
  { stepM: 1.25, widthM: 1.8, reachM: 38 },
  { stepM: 2.5, widthM: 3.4, reachM: 85 },
]);

/** From here on no grass is drawn, metres. */
export const GRASS_REACH_M = 85;

/**
 * After this many metres the pattern of the cards repeats: a whole number of
 * every ring's steps, so an offset taken modulo it moves no card.
 */
export const GRASS_PERIOD_M = 2560;

/** Blades side by side on a card. */
const BLADES = 22;

/** A share of a ring's reach from which its cards shrink into the ground. */
const SHRINK_FROM = 0.62;

/** How often the wind's clock may be read, for a page that draws on demand. */
export const GRASS_FRAME_MS = 50;

/** From this far above the ground the wind in the grass is not seen, metres. */
const WIND_SEEN_M = 30;

/** The squares of a ring that can hold a card in reach, the nearest first. */
export function ringSquares({ stepM, reachM }: GrassRing): [number, number][] {
  const last = Math.ceil(reachM / stepM);
  const squares: [number, number][] = [];
  for (let j = -last; j <= last; j += 1) {
    for (let i = -last; i <= last; i += 1) {
      // The eye stands anywhere in its square, and a card anywhere in its own.
      if (Math.hypot(i, j) * stepM <= reachM + stepM) squares.push([i, j]);
    }
  }
  // NEAR CARDS FIRST: what stands behind them is then not painted twice.
  return squares.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
}

/** The colour of each slot, linear, mixed from the looks as the ground's is. */
export function grassColours(
  tint: Pick<GroundTint, "palette" | "lookPalettes">,
  weights?: readonly number[],
): Float32Array {
  const palettes =
    tint.lookPalettes !== undefined && weights !== undefined
      ? tint.lookPalettes
      : [tint.palette];
  const shares = palettes.length === 1 ? [1] : (weights ?? [1]);
  const colour = new THREE.Color();
  const out = new Float32Array(16 * 4);
  GRASS_SLOTS.forEach((slot, i) => {
    palettes.forEach((palette, k) => {
      colour.setHex(palette[slot.palette] ?? 0, THREE.SRGBColorSpace);
      const share = shares[k] ?? 0;
      out[(i + 1) * 4]! += colour.r * share;
      out[(i + 1) * 4 + 1]! += colour.g * share;
      out[(i + 1) * 4 + 2]! += colour.b * share;
    });
    out[(i + 1) * 4 + 3] = slot.heightM;
  });
  return out;
}

/** The evenly spaced middle of a height field, as a texture and its place. */
export interface GrassHeights {
  readonly data: Float32Array;
  readonly side: number;
  /** ENU metres of the south-west post, and the metres between two. */
  readonly originX: number;
  readonly originY: number;
  readonly stepM: number;
}

/** The posts the ground near the middle is drawn from, less its datum. */
export function grassHeights(
  field: HeightfieldData | undefined,
): GrassHeights | undefined {
  if (field?.hasData !== true || field.side < 2) return undefined;
  const side = field.fine?.side ?? field.side;
  const pad = (field.side - side) / 2;
  const lines = gridOffsets(field);
  const data = new Float32Array(side * side);
  for (let r = 0; r < side; r += 1) {
    for (let c = 0; c < side; c += 1) {
      data[r * side + c] =
        field.heights[(r + pad) * field.side + c + pad]! - field.datum;
    }
  }
  return {
    data,
    side,
    originX: field.centreEnu.x + lines[pad]!,
    originY: field.centreEnu.y + lines[pad]!,
    stepM: (lines[pad + side - 1]! - lines[pad]!) / (side - 1),
  };
}

const glsl = (v: number): string =>
  Number.isInteger(v) ? v.toFixed(1) : String(v);

const NOISE = /* glsl */ `
vec4 grassHash(vec2 p) {
  vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
float grassNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(grassHash(i).x, grassHash(i + vec2(1.0, 0.0)).x, f.x),
    mix(grassHash(i + vec2(0.0, 1.0)).x, grassHash(i + vec2(1.0, 1.0)).x, f.x),
    f.y);
}`;

const VARYINGS = /* glsl */ `
varying vec4 vGrassAt;
varying vec3 vGrassGround;
varying vec3 vGrassTone;
flat varying vec4 vGrassCard;`;

const VERTEX_HEAD = /* glsl */ `
attribute vec3 grassSquare;
uniform sampler2D grassCover;
uniform sampler2D grassHeights;
uniform vec3 grassCoverAt;
uniform vec4 grassHeightsAt;
uniform vec3 grassEye;
uniform vec2 grassOffset;
uniform vec3 grassRings[${String(GRASS_RINGS.length)}];
uniform vec4 grassSlots[16];
uniform float grassTime;
${VARYINGS}
${NOISE}
// THE DRAWN TRIANGLES, not a smooth surface between the posts: a lawn is lower
// than the two differ on a slope.
vec3 grassGround(vec2 p) {
  if (grassHeightsAt.w <= 0.0) return vec3(0.0);
  vec2 at = (p - grassHeightsAt.xy) / grassHeightsAt.z;
  vec2 cell = clamp(floor(at), vec2(0.0), vec2(grassHeightsAt.w - 2.0));
  vec2 f = clamp(at - cell, 0.0, 1.0);
  ivec2 c = ivec2(cell);
  float sw = texelFetch(grassHeights, c, 0).r;
  float ne = texelFetch(grassHeights, c + ivec2(1, 1), 0).r;
  bool isSouth = f.x >= f.y;
  float other = texelFetch(grassHeights, c + (isSouth ? ivec2(1, 0) : ivec2(0, 1)), 0).r;
  vec2 rise = isSouth ? vec2(other - sw, ne - other) : vec2(ne - other, other - sw);
  return vec3(sw + dot(rise, f), rise / grassHeightsAt.z);
}`;

/**
 * Before the normal: where the card stands and how the ground lies there.
 * `grassAlive` 0 folds the card into one point.
 */
const VERTEX_PLACE = /* glsl */ `
vec3 grassRing = grassRings[int(grassSquare.z + 0.5)];
vec2 grassEyeAt = vec2(grassEye.x, -grassEye.z);
vec2 grassCell = floor((grassEyeAt + grassOffset) / grassRing.x) + grassSquare.xy;
// ONE PERIOD OF CELLS: the same card at every visit, and small numbers.
vec2 grassKey = mod(grassCell, ${glsl(GRASS_PERIOD_M)} / grassRing.x) + grassSquare.z * 97.0;
vec4 grassRnd = grassHash(grassKey);
vec4 grassRnd2 = grassHash(grassKey + 411.7);
vec2 grassPlace = (grassCell + 0.5 + (grassRnd.xy - 0.5) * 0.95) * grassRing.x - grassOffset;
vec2 grassTexel = floor(grassPlace - grassCoverAt.xy);
int grassByte = 0;
if (grassTexel.x >= 0.0 && grassTexel.y >= 0.0 && grassTexel.x < grassCoverAt.z && grassTexel.y < grassCoverAt.z) {
  grassByte = int(texelFetch(grassCover, ivec2(grassTexel), 0).r * 255.0 + 0.5);
}
vec4 grassSlot = grassSlots[grassByte & 15];
float grassRoom = float(grassByte >> 4) * ${glsl(GRASS_CLEARANCE_STEP_M)};
vec3 grassFloor = grassGround(grassPlace);
vec3 grassRoot = vec3(grassPlace.x, grassFloor.x, -grassPlace.y);
vec3 grassToEye = grassEye - grassRoot;
float grassAway = length(grassToEye);
float grassAlive = 1.0 - smoothstep(${glsl(SHRINK_FROM)}, 1.0, grassAway / grassRing.z);
if (grassByte == 0) grassAlive = 0.0;
vec3 objectNormal = normalize(vec3(-grassFloor.y, 1.0, grassFloor.z));
`;

const VERTEX_SHAPE = /* glsl */ `
vec2 grassEarth = grassPlace + grassOffset;
// TUFTS AND HOLLOWS: tall grass stands in patches, a lawn hardly differs.
float grassWild = smoothstep(0.12, 0.3, grassSlot.w);
float grassPatch = grassNoise(grassEarth / 9.0) * 0.6 + grassNoise(grassEarth / 2.3 + 71.0) * 0.4;
float grassTall = grassSlot.w * mix(0.85 + 0.3 * grassRnd.z, 0.35 + 1.15 * grassPatch + 0.35 * grassRnd.z, grassWild);
// Trodden and mown where a path runs by.
grassTall *= mix(1.0, 0.35 + 0.65 * smoothstep(0.1, 1.9, grassRoom), grassWild);
grassTall *= grassAlive;
float grassHalf = min(grassRing.y * 0.5, grassRoom);
// IT FACES THE EYE, and leans back under an eye high above it.
vec2 grassFlat = normalize(grassToEye.xz + vec2(1e-4, 0.0));
// Turned a little each, or the cards stand in rows like a fence.
float grassTurn = (grassRnd.w - 0.5) * 1.1;
grassFlat = mat2(cos(grassTurn), sin(grassTurn), -sin(grassTurn), cos(grassTurn)) * grassFlat;
vec3 grassSide = vec3(grassFlat.y, 0.0, -grassFlat.x);
float grassSteep = clamp(grassToEye.y / grassAway, 0.0, 1.0);
vec3 grassUp = normalize(vec3(0.0, 1.0, 0.0) - vec3(grassFlat.x, 0.0, grassFlat.y) * grassSteep * 0.85);
vec3 transformed = grassRoot + grassSide * position.x * 2.0 * grassHalf;
// BOTH FEET ON THE GROUND, though it slopes along the card.
transformed.y = grassGround(vec2(transformed.x, -transformed.z)).x - 0.015;
float grassGust = grassNoise(grassEarth / 11.0 - vec2(grassTime * 0.55, grassTime * 0.21));
float grassSway = (grassGust - 0.35) * 0.55 + 0.07 * sin(grassTime * 2.3 + grassRnd.z * 6.28);
transformed += position.y * grassTall * (grassUp + vec3(0.8, 0.0, 0.45) * grassSway * grassWild);
if (grassAlive <= 0.0) transformed = grassRoot - vec3(0.0, 2.0, 0.0);
vGrassAt = vec4(position.x * 2.0 * grassHalf, position.y * grassTall, position.y, grassAway);
vGrassGround = grassSlot.rgb;
float grassDry = grassNoise(grassEarth / 23.0 + 13.0);
vGrassTone = vec3(grassDry, grassPatch, grassWild);
vGrassCard = vec4(grassRnd2.xyz, grassRing.y);
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float grassTime;
${VARYINGS}
${NOISE}`;

const FRAGMENT_COLOUR = /* glsl */ `
{
  float cellM = vGrassCard.w / ${glsl(BLADES)};
  float x = vGrassAt.x / cellM;
  float y = vGrassAt.z;
  float pixel = fwidth(x);
  // FAR BLADES ARE WIDER, or they fall between the pixels and glitter.
  float wide = max(0.34, pixel * 0.6);
  float middle = floor(x);
  float best = -1.0;
  vec4 blade = vec4(0.0);
  for (int k = -2; k <= 2; k++) {
    float cell = middle + float(k);
    vec4 h = grassHash(vec2(cell + 57.0, vGrassCard.x * 311.0));
    float tall = 0.45 + 0.55 * h.x;
    float up = y / tall;
    if (up >= 1.0) continue;
    float lean = (h.y - 0.5) * 2.6 + sin(grassTime * 2.9 + h.w * 6.28) * 0.12 * vGrassTone.z;
    float across = abs(x - (cell + 0.2 + 0.6 * h.z + lean * up * up));
    float half_ = wide * (0.75 + 0.5 * h.w) * (1.0 - up * up);
    // The blade whose tip is lowest here stands in front.
    if (across < half_ && h.w > best) {
      best = h.w;
      blade = vec4(h.xyz, up);
    }
  }
  if (best < 0.0) discard;
  float far = smoothstep(${glsl(GRASS_REACH_M * 0.12)}, ${glsl(GRASS_REACH_M * 0.85)}, vGrassAt.w);
  // DARK AT THE FOOT, light at the tip: what makes single blades of a green.
  float light = mix(0.62, 1.28, smoothstep(0.0, 1.0, y));
  light *= 0.86 + 0.28 * blade.y;
  vec3 colour = vGrassGround * mix(light, 1.0, far * 0.85);
  // Some straw in it, more where the ground is dry.
  float straw = smoothstep(0.8, 1.0, blade.z * 0.75 + vGrassTone.x * 0.45) * 0.55 * (1.0 - far);
  colour = mix(colour, vec3(dot(colour, vec3(0.3, 0.6, 0.1))) * vec3(1.55, 1.3, 0.72), straw);
  diffuseColor.rgb *= colour;
}`;

/** The uniforms of a field of grass, shared with its program. */
export interface GrassUniforms {
  [name: string]: THREE.IUniform;
  readonly grassCover: { value: THREE.Texture | null };
  readonly grassHeights: { value: THREE.Texture | null };
  readonly grassCoverAt: { value: THREE.Vector3 };
  readonly grassHeightsAt: { value: THREE.Vector4 };
  readonly grassEye: { value: THREE.Vector3 };
  readonly grassOffset: { value: THREE.Vector2 };
  readonly grassRings: { value: THREE.Vector3[] };
  readonly grassSlots: { value: Float32Array };
  readonly grassTime: { value: number };
}

function newUniforms(): GrassUniforms {
  return {
    grassCover: { value: null },
    grassHeights: { value: null },
    grassCoverAt: { value: new THREE.Vector3() },
    grassHeightsAt: { value: new THREE.Vector4() },
    grassEye: { value: new THREE.Vector3() },
    grassOffset: { value: new THREE.Vector2() },
    grassRings: {
      value: GRASS_RINGS.map(
        (r) => new THREE.Vector3(r.stepM, r.widthM, r.reachM),
      ),
    },
    grassSlots: { value: new Float32Array(16 * 4) },
    grassTime: { value: 0 },
  };
}

/** The ground's own kind of material, so that both take the light alike. */
export function grassMaterial(
  uniforms: GrassUniforms,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const inVertex = "grass: the vertex shader";
    const inFragment = "grass: the fragment shader";
    let vertex = insertAfterAnchor(
      shader.vertexShader,
      "#include <common>",
      VERTEX_HEAD,
      inVertex,
    );
    for (const [chunk, code] of [
      ["#include <beginnormal_vertex>", VERTEX_PLACE],
      ["#include <begin_vertex>", VERTEX_SHAPE],
    ] as const) {
      // IN PLACE OF three's own lines, which declare the same names.
      vertex = insertAfterAnchor(vertex, chunk, code, inVertex).replace(
        chunk,
        "",
      );
    }
    shader.vertexShader = vertex;
    let fragment = insertAfterAnchor(
      shader.fragmentShader,
      "#include <common>",
      FRAGMENT_HEAD,
      inFragment,
    );
    fragment = insertAfterAnchor(
      fragment,
      "#include <color_fragment>",
      FRAGMENT_COLOUR,
      inFragment,
    );
    // A card is lit as the ground under it, whichever side is seen.
    fragment = insertAfterAnchor(
      fragment,
      "#include <normal_fragment_begin>",
      "\nnormal = normalize(vNormal);",
      inFragment,
    );
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => "grass-field";
  return material;
}

function cardGeometry(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0],
      3,
    ),
  );
  // Without normals three shades flat and declares none to the shader.
  geometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const squares = GRASS_RINGS.flatMap((ring, k) =>
    ringSquares(ring).flatMap(([i, j]) => [i, j, k]),
  );
  geometry.setAttribute(
    "grassSquare",
    new THREE.InstancedBufferAttribute(Int8Array.from(squares), 3),
  );
  geometry.instanceCount = squares.length / 3;
  return geometry;
}

function dataTexture(
  data: Uint8Array | Float32Array,
  side: number,
): THREE.DataTexture {
  const isBytes = data instanceof Uint8Array;
  const texture = new THREE.DataTexture(
    data as Uint8Array<ArrayBuffer>,
    side,
    side,
    THREE.RedFormat,
    isBytes ? THREE.UnsignedByteType : THREE.FloatType,
  );
  // A row of an odd width is not 4-byte aligned.
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

export class GrassField {
  readonly mesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.MeshStandardMaterial
  >;
  readonly uniforms = newUniforms();
  private cover: GrassCover | undefined;
  private heights: GrassHeights | undefined;
  private heightOverGroundM = Infinity;

  constructor(parent: THREE.Object3D) {
    this.mesh = new THREE.Mesh(cardGeometry(), grassMaterial(this.uniforms));
    this.mesh.name = "grass";
    this.mesh.visible = false;
    // It goes with the eye, and its geometry has no bounds.
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    // Nothing to click, and another material would draw every card at 0.
    this.mesh.userData["cosmetic"] = true;
    this.mesh.userData["aoNormals"] = false;
    this.mesh.raycast = () => undefined;
    parent.add(this.mesh);
  }

  /**
   * Grows on `cover`, whose frame lies `shift` metres east and north of the
   * parent's; undefined grows nothing. The same cover again moves only.
   */
  setCover(
    cover: GrassCover | undefined,
    shift: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
  ): void {
    const { grassCover, grassCoverAt } = this.uniforms;
    if (cover !== this.cover) {
      this.cover = cover;
      grassCover.value?.dispose();
      grassCover.value =
        cover === undefined || cover.side === 0
          ? null
          : dataTexture(cover.data, cover.side);
    }
    if (cover === undefined) return;
    grassCoverAt.value.set(
      cover.originX + shift.x,
      cover.originY + shift.y,
      cover.side,
    );
  }

  /** The ground as it is drawn now, in the parent's frame; undefined is flat. */
  setHeights(field: HeightfieldData | undefined): void {
    const { grassHeights: texture, grassHeightsAt } = this.uniforms;
    texture.value?.dispose();
    const heights = (this.heights = grassHeights(field));
    texture.value =
      heights === undefined ? null : dataTexture(heights.data, heights.side);
    if (heights === undefined) grassHeightsAt.value.set(0, 0, 1, 0);
    else {
      const { originX, originY, stepM, side } = heights;
      grassHeightsAt.value.set(originX, originY, stepM, side);
    }
  }

  /** The colours of the ground it stands on (`weights`: of a tint in looks). */
  setColours(
    tint: Pick<GroundTint, "palette" | "lookPalettes">,
    weights?: readonly number[],
  ): void {
    this.uniforms.grassSlots.value.set(grassColours(tint, weights));
  }

  /** Where the parent's origin lies on the Earth, metres: see the period. */
  setOffset(east: number, north: number): void {
    const wrap = (v: number): number =>
      ((v % GRASS_PERIOD_M) + GRASS_PERIOD_M) % GRASS_PERIOD_M;
    this.uniforms.grassOffset.value.set(wrap(east), wrap(north));
  }

  /**
   * Once a frame before it is drawn. `isWanted`: whether the painted ground is
   * there to grow on. From high above there is nothing to draw.
   */
  follow(camera: THREE.Camera, isWanted: boolean): void {
    const eye = camera.getWorldPosition(this.uniforms.grassEye.value);
    this.mesh.parent?.worldToLocal(eye);
    this.heightOverGroundM = eye.y - this.groundNear(eye);
    this.mesh.visible =
      isWanted &&
      this.uniforms.grassCover.value !== null &&
      this.heightOverGroundM < GRASS_REACH_M;
  }

  /** The height of the post next to a place; 0 without a height field. */
  private groundNear({ x, z }: THREE.Vector3): number {
    if (this.heights === undefined) return 0;
    const { data, side, originX, originY, stepM } = this.heights;
    const at = (v: number): number =>
      Math.min(side - 1, Math.max(0, Math.round(v / stepM)));
    return data[at(-z - originY) * side + at(x - originX)]!;
  }

  /** The wind's clock, in seconds: any steady one. */
  advance(seconds: number): void {
    // A SMALL NUMBER: sines of large ones lose their last digits on phones.
    this.uniforms.grassTime.value = seconds % 3600;
  }

  /** Whether grass that moves can be seen, for a page that draws on demand. */
  get moves(): boolean {
    return this.mesh.visible && this.heightOverGroundM < WIND_SEEN_M;
  }

  /** What one frame of it costs, for the readouts. */
  get drawn(): { readonly cards: number; readonly triangles: number } {
    const cards = this.mesh.visible ? this.mesh.geometry.instanceCount : 0;
    return { cards, triangles: cards * 2 };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.uniforms.grassCover.value?.dispose();
    this.uniforms.grassHeights.value?.dispose();
  }
}
