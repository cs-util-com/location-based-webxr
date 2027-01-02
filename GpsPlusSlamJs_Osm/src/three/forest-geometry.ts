/**
 * What the forest renderer's two rings share: the crown and stand-in
 * geometry, the GLSL that decodes a packed tree (`mesh/forest-tile-pack.ts`)
 * into the frame and decides which ring draws it, the CPU mirror of that
 * GLSL, and the CPU mix of the forest tones over the colour looks. One module,
 * so the near crowns and the stand-ins can never disagree about where a tree
 * stands or where the hand-off lies.
 *
 * @see forest-geometry.ts.md
 */

import * as THREE from "three";

import type { CityColourScheme } from "../mesh/colour-scheme.js";
import { FOREST_MAX_TONES } from "../mesh/colour-scheme.js";
import { FOREST_TREE_WORDS } from "../mesh/forest-tile-pack.js";
import type { ForestTile } from "../mesh/forest-tiles.js";
import {
  crownHull,
  FOREST_BROADLEAF_CROWN,
  FOREST_NEEDLE_CROWN,
} from "./crown-hull.js";
import {
  clusterCrown,
  detailCrown,
  detailFir,
  tieredFir,
} from "./crown-shapes.js";
import { checkedWeightList } from "./look-colours.js";

/** A broadleaf crown's foot above the ground, as a share of the tree height. */
export const FOREST_BROAD_LIFT = 0.28;
/** A broadleaf crown's height, as a share of the tree height. */
export const FOREST_BROAD_CROWN = 0.78;
/** A conifer crown's foot above the ground, in metres (its height is the tree's). */
export const FOREST_NEEDLE_LIFT_M = 0.5;

/** The tone slots per leaf form in the palette uniform. */
export const FOREST_TONE_SLOTS = FOREST_MAX_TONES;

/** A tile's place in the frame (`forestTileTransform`). */
export interface ForestPlacement {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly xScale: number;
}

/** The forest tones of one colour look. */
export type ForestLook = Pick<
  CityColourScheme,
  "forestBroadleafTones" | "forestNeedleTones"
>;

/** Which ring draws a tree: none, the near crowns or the stand-ins. */
export type ForestRing = "none" | "near" | "far";

/** The ring uniform's values: the hand-off base, the far edge, the rank cap. */
export interface ForestRingLimits {
  readonly nearM: number;
  readonly farM: number;
  /** Stand-ins draw a tree only when its rank is below this (0-256). */
  readonly farRankLimit: number;
}

/**
 * A crown shape of the near ring: `plain`, today's revolved crowns (64 and
 * 14 triangles); `mid` and `close`, the "detail" set's shapes out to the
 * near ring's edge and close to the eye (`crown-shapes.ts`).
 */
export type ForestCrownShape = "plain" | "mid" | "close";

const crowns = new Map<string, THREE.BufferGeometry>();
let standInQuad: THREE.BufferAttribute | undefined;

const CROWN_BUILDERS: Readonly<
  Record<
    ForestCrownShape,
    readonly [() => THREE.BufferGeometry, () => THREE.BufferGeometry]
  >
> = {
  plain: [
    () => crownHull(FOREST_BROADLEAF_CROWN.sides, FOREST_BROADLEAF_CROWN.rings),
    () => crownHull(FOREST_NEEDLE_CROWN.sides, FOREST_NEEDLE_CROWN.rings),
  ],
  mid: [() => clusterCrown(), () => tieredFir()],
  close: [() => detailCrown(), () => detailFir()],
};

/**
 * The shared crown of a leaf form and shape (default `plain`), unit sized:
 * made on first use, flagged `userData.sharedResources`, never disposed. A
 * near tile's geometry borrows its attributes and must remove them before
 * it is disposed.
 */
export function forestCrownGeometry(
  needle: boolean,
  shape: ForestCrownShape = "plain",
): THREE.BufferGeometry {
  const key = `${shape} ${needle ? "needle" : "broad"}`;
  let crown = crowns.get(key);
  if (crown === undefined) {
    crown = shared(CROWN_BUILDERS[shape][needle ? 1 : 0]());
    crowns.set(key, crown);
  }
  return crown;
}

function shared(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.userData["sharedResources"] = true;
  return geometry;
}

/**
 * The stand-in quad's positions: two triangles over -1..1 in x and y
 * (6 vertices, non-indexed). Shared and never disposed, like the crowns.
 */
export function forestStandInQuad(): THREE.BufferAttribute {
  standInQuad ??= new THREE.Float32BufferAttribute(
    [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0],
    3,
  );
  return standInQuad;
}

/** The `forestTile` uniform of a placement: offset x, 0, offset z, x scale. */
export function forestPlacementUniform(
  p: ForestPlacement,
  out = new THREE.Vector4(),
): THREE.Vector4 {
  return out.set(p.offsetX, 0, -p.offsetY, p.xScale);
}

/**
 * A tile's trees in its own coordinates (x east, z minus north, y up from
 * the ground), as the near ring's object space: the box of the feet, the
 * lowest ground, the highest crown top and the widest crown's half width.
 * Undefined for an empty tile.
 */
export interface ForestTileExtent {
  readonly minX: number;
  readonly maxX: number;
  readonly minNorth: number;
  readonly maxNorth: number;
  readonly minGround: number;
  readonly maxTop: number;
  readonly maxHalfWidth: number;
}

export function forestTileExtent(
  tile: ForestTile,
): ForestTileExtent | undefined {
  const n = tile.words.length / FOREST_TREE_WORDS;
  if (n === 0) return undefined;
  const e = {
    minX: Infinity,
    maxX: -Infinity,
    minNorth: Infinity,
    maxNorth: -Infinity,
    minGround: Infinity,
    maxTop: -Infinity,
    maxHalfWidth: 0,
  };
  for (let i = 0; i < n; i++) {
    const t = decodeTree(tile.words, i);
    e.minX = Math.min(e.minX, t.x);
    e.maxX = Math.max(e.maxX, t.x);
    e.minNorth = Math.min(e.minNorth, t.y);
    e.maxNorth = Math.max(e.maxNorth, t.y);
    e.minGround = Math.min(e.minGround, t.ground);
    e.maxTop = Math.max(e.maxTop, t.ground + crownTop(t.height, t.needle));
    e.maxHalfWidth = Math.max(e.maxHalfWidth, t.width / 2);
  }
  return e;
}

function crownTop(height: number, needle: boolean): number {
  return needle
    ? FOREST_NEEDLE_LIFT_M + height
    : (FOREST_BROAD_LIFT + FOREST_BROAD_CROWN) * height;
}

/** The sphere holding every crown of an extent, in the tile's coordinates. */
export function forestExtentSphere(e: ForestTileExtent): THREE.Sphere {
  const hx = (e.maxX - e.minX) / 2;
  const hy = (e.maxTop - e.minGround) / 2;
  const hz = (e.maxNorth - e.minNorth) / 2;
  return new THREE.Sphere(
    new THREE.Vector3(
      (e.minX + e.maxX) / 2,
      (e.minGround + e.maxTop) / 2,
      -(e.minNorth + e.maxNorth) / 2,
    ),
    Math.hypot(hx, hy, hz) + e.maxHalfWidth,
  );
}

/** The fields of a packed tree the renderer reads, decoded as the GLSL does. */
interface DecodedTree {
  readonly x: number;
  readonly y: number;
  readonly ground: number;
  readonly height: number;
  readonly width: number;
  readonly needle: boolean;
  readonly rank: number;
  readonly dither: number;
}

const groundView = new DataView(new ArrayBuffer(4));

/** The foot's packed east, north and ground, the one reader of words 0 and 1. */
const packedFoot = { x: 0, y: 0, ground: 0 };
function readFoot(words: Uint32Array, i: number): typeof packedFoot {
  const w0 = words[i * 4] ?? 0;
  groundView.setUint32(0, words[i * 4 + 1] ?? 0, true);
  packedFoot.x = Math.fround(((w0 << 16) >> 16) / 100);
  packedFoot.y = Math.fround((w0 >> 16) / 100);
  packedFoot.ground = groundView.getFloat32(0, true);
  return packedFoot;
}

function decodeTree(words: Uint32Array, i: number): DecodedTree {
  const w2 = words[i * 4 + 2] ?? 0;
  const w3 = words[i * 4 + 3] ?? 0;
  const { x, y, ground } = readFoot(words, i);
  return {
    x,
    y,
    ground,
    height: (w2 & 0xff) / 10,
    width: ((w2 >>> 8) & 0xff) / 20,
    needle: ((w2 >>> 16) & 1) === 1,
    rank: (w3 >>> 8) & 0xff,
    dither: (w3 >>> 16) & 0xff,
  };
}

/**
 * Where tree `index` of `words` stands in the frame (x east, y up, z minus
 * north), in the GLSL's float32 steps: `x*xScale + offsetX`,
 * `ground`, `-y + offsetZ`.
 */
export function forestTreeInFrame(
  words: Uint32Array,
  index: number,
  uniform: THREE.Vector4,
): THREE.Vector3 {
  const t = readFoot(words, index);
  const f = Math.fround;
  return new THREE.Vector3(
    f(f(t.x * f(uniform.w)) + f(uniform.x)),
    f(t.ground + f(uniform.y)),
    f(-t.y + f(uniform.z)),
  );
}

const crownPlace = new THREE.Vector3();
const crownTurn = new THREE.Quaternion();
const crownSize = new THREE.Vector3();
const CROWN_UP = new THREE.Vector3(0, 1, 0);

/**
 * Places a unit crown (`forestCrownGeometry`) as the near ring draws tree
 * `index` of `words`, in the frame: the vertex shader's `forestYaw`, crown
 * lift and crown height on the CPU.
 */
export function forestCrownMatrix(
  words: Uint32Array,
  index: number,
  uniform: THREE.Vector4,
  out: THREE.Matrix4,
): THREE.Matrix4 {
  const t = decodeTree(words, index);
  const yaw = ((words[index * 4 + 3] ?? 0) & 0xff) * ((2 * Math.PI) / 256);
  crownPlace.copy(forestTreeInFrame(words, index, uniform));
  crownPlace.y += t.needle
    ? FOREST_NEEDLE_LIFT_M
    : FOREST_BROAD_LIFT * t.height;
  crownTurn.setFromAxisAngle(CROWN_UP, yaw);
  crownSize.set(
    t.width,
    t.needle ? t.height : FOREST_BROAD_CROWN * t.height,
    t.width,
  );
  return out.compose(crownPlace, crownTurn, crownSize);
}

/** One list a sort wrote: how many trees, and which of its records changed. */
export interface ForestSortedList {
  readonly count: number;
  /**
   * The records `from <= i < to` hold every one that now differs from what
   * the list held before; both 0 when none does.
   */
  readonly from: number;
  readonly to: number;
}

/**
 * Copies a run's packed trees into `closeWords` (each tree whose foot in the
 * frame is within its dithered `forestHandOffM(detailM, dither)` of `eye`)
 * or `midWords` (every other tree), each tree into exactly one, in the run's
 * order; returns for each list its length and the span of records that
 * changed. The detail crown set's sort: it takes the foot by the float32
 * steps of `forestTreeInFrame`, so the close ring and the near hand-off
 * share one decode. A step of the eye runs it over every tree near the close
 * ring's edge, tens of thousands in a solid wood, so the loop compares
 * squared distances and copies word by word: no call that allocates or
 * checks per tree.
 */
export function partitionForestRun(
  run: Uint32Array,
  uniform: THREE.Vector4,
  eye: THREE.Vector3,
  detailM: number,
  closeWords: Uint32Array,
  midWords: Uint32Array,
): { close: ForestSortedList; mid: ForestSortedList } {
  const f = Math.fround;
  const scaleX = f(uniform.w);
  const offsetX = f(uniform.x);
  const offsetY = f(uniform.y);
  const offsetZ = f(uniform.z);
  const close = { count: 0, from: -1, to: 0 };
  const mid = { count: 0, from: -1, to: 0 };
  for (let at = 0; at < run.length; at += FOREST_TREE_WORDS) {
    const w3 = run[at + 3] ?? 0;
    const foot = readFoot(run, at / FOREST_TREE_WORDS);
    const dx = f(f(foot.x * scaleX) + offsetX) - eye.x;
    const dy = f(foot.ground + offsetY) - eye.y;
    const dz = f(-foot.y + offsetZ) - eye.z;
    const handOff = forestHandOffM(detailM, (w3 >>> 16) & 0xff);
    const isClose = dx * dx + dy * dy + dz * dz <= handOff * handOff;
    const list = isClose ? close : mid;
    const into = isClose ? closeWords : midWords;
    const to = list.count * FOREST_TREE_WORDS;
    let same = true;
    for (let w = 0; w < FOREST_TREE_WORDS; w++) {
      const word = run[at + w] ?? 0;
      if (into[to + w] !== word) {
        into[to + w] = word;
        same = false;
      }
    }
    if (!same) {
      if (list.from < 0) list.from = list.count;
      list.to = list.count + 1;
    }
    list.count++;
  }
  close.from = Math.max(0, close.from);
  mid.from = Math.max(0, mid.from);
  return { close, mid };
}

/** The hand-off distance of a tree with dither byte `dither`. */
export function forestHandOffM(nearM: number, dither: number): number {
  return nearM * (0.8 + (0.4 * dither) / 255);
}

/**
 * The ring that draws tree `index` of `words` for an eye in the frame: the
 * CPU mirror of `forestNearDraws` and `forestFarDraws`. `inNearPrefix` says
 * whether the near ring holds the tree at all (its tile is near and the tree
 * is within its run's drawn prefix).
 */
export function forestTreeRing(
  words: Uint32Array,
  index: number,
  uniform: THREE.Vector4,
  eye: THREE.Vector3,
  ring: ForestRingLimits,
  inNearPrefix: boolean,
): ForestRing {
  const t = decodeTree(words, index);
  const d = forestTreeInFrame(words, index, uniform).distanceTo(eye);
  const handOff = forestHandOffM(ring.nearM, t.dither);
  if (d <= handOff) return inNearPrefix ? "near" : "none";
  return d <= ring.farM && t.rank < ring.farRankLimit ? "far" : "none";
}

/**
 * The GLSL both rings share (GLSL ES 3.00): the packed tree attribute, the
 * shared uniforms, the decode into the frame, the crown placement, the
 * tone and the ring tests. Each material declares where its `forestTile`
 * placement comes from.
 */
export const FOREST_TREE_GLSL = /* glsl */ `
attribute uvec4 forestTree;
uniform vec3 forestEye;
uniform vec4 forestRing;
uniform vec3 forestTones[${2 * FOREST_TONE_SLOTS}];
struct ForestTree {
  vec3 local;
  vec3 base;
  float height;
  float width;
  bool needle;
  uint seed;
  float yaw;
  float rank;
  float dither;
};
int forestSigned16(uint v) {
  int i = int(v & 65535u);
  return i >= 32768 ? i - 65536 : i;
}
ForestTree forestDecode(uvec4 w, vec4 tile) {
  ForestTree t;
  float fx = float(forestSigned16(w.x)) / 100.0;
  float fy = float(forestSigned16(w.x >> 16u)) / 100.0;
  float ground = uintBitsToFloat(w.y);
  t.local = vec3(fx, ground, -fy);
  t.base = vec3(fx * tile.w + tile.x, ground + tile.y, -fy + tile.z);
  t.height = float(w.z & 255u) / 10.0;
  t.width = float((w.z >> 8u) & 255u) / 20.0;
  t.needle = ((w.z >> 16u) & 1u) == 1u;
  t.seed = (w.z >> 24u) & 255u;
  t.yaw = float(w.w & 255u) * (6.283185307179586 / 256.0);
  t.rank = float((w.w >> 8u) & 255u);
  t.dither = float((w.w >> 16u) & 255u);
  return t;
}
float forestCrownLift(ForestTree t) {
  return t.needle ? ${FOREST_NEEDLE_LIFT_M.toFixed(2)} : ${FOREST_BROAD_LIFT.toFixed(2)} * t.height;
}
float forestCrownHeight(ForestTree t) {
  return t.needle ? t.height : ${FOREST_BROAD_CROWN.toFixed(2)} * t.height;
}
vec3 forestYaw(ForestTree t, vec3 v) {
  float c = cos(t.yaw);
  float s = sin(t.yaw);
  return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}
vec3 forestToneOf(ForestTree t) {
  int i = int(t.seed % ${FOREST_TONE_SLOTS}u) + (t.needle ? ${FOREST_TONE_SLOTS} : 0);
  return forestTones[i];
}
float forestHandOff(ForestTree t) {
  return forestRing.x * (0.8 + 0.4 * t.dither / 255.0);
}
bool forestNearDraws(ForestTree t) {
  return distance(t.base, forestEye) <= forestHandOff(t);
}
bool forestFarDraws(ForestTree t) {
  float d = distance(t.base, forestEye);
  return d > forestHandOff(t) && d <= forestRing.y && t.rank < forestRing.z;
}
`;

const linear = new THREE.Color();

/**
 * Writes the palette uniform (`2 x FOREST_TONE_SLOTS` linear RGB triples,
 * broadleaf then conifer) as `sum(weights[k] * looks[k])`. Slot `j` of a
 * list of `n` tones holds tone `j mod n`, so a tree with colour seed `s`
 * shows tone `(s mod 16) mod n` of each look. Each tone is converted from
 * sRGB to linear light before the mix, so a half-way mix is a mix of light.
 * RangeError for no looks, a weight count that is not the look count, or a
 * weight that is negative or not finite.
 */
export function mixForestTones(
  looks: readonly ForestLook[],
  weights: readonly number[],
  out: Float32Array,
): void {
  const list = checkedWeightList(weights, "forest look weights");
  if (looks.length === 0 || list.length !== looks.length) {
    throw new RangeError(
      `the forest has ${looks.length} looks, got ${list.length} weights`,
    );
  }
  for (const [k, look] of looks.entries()) {
    checkTones(k, "forestBroadleafTones", look.forestBroadleafTones);
    checkTones(k, "forestNeedleTones", look.forestNeedleTones);
  }
  out.fill(0);
  for (const [k, look] of looks.entries()) {
    const w = list[k] ?? 0;
    if (w === 0) continue;
    addTones(look.forestBroadleafTones, w, out, 0);
    addTones(look.forestNeedleTones, w, out, FOREST_TONE_SLOTS);
  }
}

/** RangeError unless `tones` can fill the slots: 1 to `FOREST_TONE_SLOTS`. */
function checkTones(
  look: number,
  name: string,
  tones: readonly number[],
): void {
  if (tones.length < 1 || tones.length > FOREST_TONE_SLOTS) {
    throw new RangeError(
      `look ${look} ${name} needs 1-${FOREST_TONE_SLOTS} tones, got ${tones.length}`,
    );
  }
}

function addTones(
  tones: readonly number[],
  weight: number,
  out: Float32Array,
  first: number,
): void {
  for (let j = 0; j < FOREST_TONE_SLOTS; j++) {
    linear.setHex(tones[j % tones.length] ?? 0, THREE.SRGBColorSpace);
    const at = (first + j) * 3;
    out[at] = (out[at] ?? 0) + weight * linear.r;
    out[at + 1] = (out[at + 1] ?? 0) + weight * linear.g;
    out[at + 2] = (out[at + 2] ?? 0) + weight * linear.b;
  }
}
