/**
 * Tufts of grass and flowers near the camera: large, few and low-poly, each
 * blade bent and moved by the wind in the vertex shader. Two draws share one
 * shader: full tufts close by, and plain ones of a third of the triangles
 * beyond.
 *
 * NO EDGE WHERE THE GRASS ENDS. Every tuft has its own reach, over which it
 * sinks into the ground and takes the ground's colour; the far form is the near
 * one with its blades drawn straight, and they are straight where it takes over.
 *
 * @see meadow-tufts.ts.md
 */

import * as THREE from "three";

import { GROUND_TINT_PALETTE_LENGTH } from "../mesh/ground-tint.js";
import {
  TUFT_BLOCK_FIELDS,
  TUFT_BLOCK_M,
  TUFT_FIELDS,
  TUFT_HEIGHT_UNIT_M,
  type MeadowTufts,
} from "../mesh/meadow-tufts.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/** The farthest a tuft is seen, metres; a short one ends at half of it. */
export const TUFT_REACH_M = 90;
/** From here on a tuft is drawn in its plain form, metres. */
export const TUFT_PLAIN_M = 22;
/** The most tufts drawn of each form. */
export const MAX_NEAR_TUFTS = 500;
export const MAX_PLAIN_TUFTS = 2300;

/** The camera moves or turns this far before the tufts are chosen again. */
const STEP_M = 2;
const STEP_COS = Math.cos((5 * Math.PI) / 180);
/** Chosen beyond the picture's edge, for the turns in between, metres. */
const MARGIN_M = 9;

const BLADES = 8;
/** Blades of the plain form; the others are gone where it takes over. */
const PLAIN_BLADES = 5;
const HEADS = 5;

/**
 * The shapes, in the order of `TUFT_KIND`: the length and the width of a blade
 * and how far its foot stands from the middle, metres, and how far it leans;
 * then how many heads, how wide and how high they are, metres, and how much
 * longer than the blades their stalks are.
 */
const SHAPES: readonly (readonly number[])[] = [
  [0.3, 0.095, 0.17, 0.8, 0, 0, 0, 1],
  [0.6, 0.1, 0.17, 0.7, 0, 0, 0, 1],
  [0.46, 0.08, 0.15, 0.6, 4, 0.05, 0.22, 1.7],
  [0.15, 0.08, 0.2, 0.9, 5, 0.06, 0.02, 1.35],
  [0.38, 0.08, 0.17, 0.7, 5, 0.07, 0.03, 1.6],
  [0.26, 0.17, 0.06, 1.15, 0, 0, 0, 1],
];

/** The colours of flowers, sRGB, in the order `mesh/meadow-tufts.ts` names them. */
const BLOOMS: readonly number[] = [
  0xf6f2e4, 0xf2c83c, 0xd9503a, 0x6f86d6, 0xa779c4, 0xe79ab2, 0xf3e3a0,
  0xe99a3e,
];
/** Ears of grass, and the heart of a flower. */
const EAR_RGB = 0xd9c68a;
const HEART_RGB = 0xe8b93a;

const vec3 = (rgb: number): string => {
  const { r, g, b } = new THREE.Color(rgb);
  return `vec3(${[r, g, b].map((v) => v.toFixed(4)).join(", ")})`;
};
const vec4 = (v: readonly number[]): string =>
  `vec4(${v.map((n) => n.toFixed(4)).join(", ")})`;

/** One tuft of every shape at once: the shader bends it into its kind. */
function tuftGeometry(): {
  readonly parts: THREE.BufferAttribute;
  readonly near: number[];
  readonly plain: number[];
} {
  // Per vertex: across, along, which blade or head, and 1 for a head.
  const parts: number[] = [];
  const near: number[] = [];
  const plain: number[] = [];
  const vertex = (...part: number[]): number => parts.push(...part) / 4 - 1;
  for (let blade = 0; blade < BLADES; blade += 1) {
    const [a, b] = [vertex(-1, 0, blade, 0), vertex(1, 0, blade, 0)];
    const [c, d] = [vertex(-0.8, 0.5, blade, 0), vertex(0.8, 0.5, blade, 0)];
    const tip = vertex(0, 1, blade, 0);
    near.push(a, b, d, a, d, c, c, d, tip);
    if (blade < PLAIN_BLADES) plain.push(a, b, tip);
  }
  for (let head = 0; head < HEADS; head += 1) {
    const top = vertex(-1, 1, head, 1);
    // FIVE PETALS with gaps between them; the plain form has two wide ones.
    for (let petal = 0; petal < 5; petal += 1) {
      const [a, b] = [-0.38, 0.38].map((half) =>
        vertex(petal + 0.5 + half, 0, head, 1),
      );
      near.push(a!, b!, top);
      if (petal === 0 || petal === 2) plain.push(a!, b!, top);
    }
  }
  return {
    parts: new THREE.Float32BufferAttribute(parts, 4),
    near,
    plain,
  };
}

const DECLARATIONS = /* glsl */ `
attribute vec4 tuftPart;
attribute vec3 tuftPlace;
attribute vec4 tuftLook;
uniform vec3 tuftGround[${String(GROUND_TINT_PALETTE_LENGTH)}];
uniform vec2 tuftEnd;
uniform float tuftTime;
varying vec3 vTuftColour;
const vec4 TUFT_BLADE[6] = vec4[6](${SHAPES.map((s) => vec4(s.slice(0, 4))).join(", ")});
const vec4 TUFT_HEAD[6] = vec4[6](${SHAPES.map((s) => vec4(s.slice(4))).join(", ")});
const vec3 TUFT_BLOOM[8] = vec3[8](${BLOOMS.map(vec3).join(", ")});
float tuftRandom(float a, float b) {
  return fract(sin(a * 12.9898 + b * 78.233) * 437.5453);
}
`;

/**
 * Sets `transformed` and the colour. Every length in metres. (Notes stand here:
 * what is inside the text is shipped.)
 *
 * - IT SINKS over the second half of its own reach (`tuftUp`), a hand's breadth
 *   into the ground, which is not quite as flat as its mesh: no line where
 *   grass ends. `tuftPlain` is 1 from where the plain form takes over.
 * - A head sits on the blade of its number, which is its stalk. Its petals
 *   stand up a little round the heart, and the flower looks outward: flat on
 *   its stalk it is a line to someone who stands beside it.
 * - THE WIND (`tuftGust`) is a wave that runs over the ground, and a tremble of
 *   each blade. A blade leans out more towards its tip, and comes down by as
 *   much.
 * - The colour goes from the ground's own green to a lighter tip, each tuft a
 *   little its own.
 */
const PLACE = /* glsl */ `
int tuftKind = int(mod(tuftLook.x, 8.0));
float tuftSeed = tuftLook.z;
vec4 tuftBlade = TUFT_BLADE[tuftKind];
vec4 tuftHead = TUFT_HEAD[tuftKind];
float tuftAway = length((modelViewMatrix * vec4(tuftPlace, 1.0)).xyz);
float tuftReach = tuftEnd.x * (tuftKind == 0 || tuftKind == 3 ? 0.55 : 1.0) * (0.5 + 0.5 * tuftRandom(tuftSeed, 7.0));
float tuftUp = 1.0 - smoothstep(0.5 * tuftReach, tuftReach, tuftAway);
float tuftPlain = smoothstep(0.55 * tuftEnd.y, tuftEnd.y, tuftAway);
float tuftSize = mix(0.55, 1.6, tuftLook.y / 255.0);
bool tuftIsHead = tuftPart.w > 0.5;
float tuftId = tuftPart.z;
float tuftIsStalk = tuftId < tuftHead.x ? 1.0 : 0.0;
float tuftTurn = 6.2832 * (tuftId * 0.381966 + tuftRandom(tuftSeed, 1.0)) + 0.9 * tuftRandom(tuftSeed, tuftId + 2.0);
vec2 tuftOut = vec2(cos(tuftTurn), sin(tuftTurn));
float tuftLong = tuftBlade.x * (0.7 + 0.5 * tuftRandom(tuftSeed, tuftId + 20.0)) * mix(1.0, tuftHead.w, tuftIsStalk);
float tuftLean = tuftBlade.w * (0.5 + 0.9 * tuftRandom(tuftSeed, tuftId + 40.0)) * mix(1.0, 0.45, tuftIsStalk);
float tuftT = tuftIsHead ? 1.0 : tuftPart.y;
float tuftGust = sin(dot(tuftPlace.xz, vec2(0.21, 0.13)) - tuftTime * 1.1) * 0.6
  + sin(dot(tuftPlace.xz, vec2(-0.07, 0.35)) - tuftTime * 1.9) * 0.3
  + sin(tuftTime * 3.7 + tuftSeed + tuftId * 2.1) * 0.12;
vec2 tuftBend = tuftOut * tuftLean + vec2(0.85, 0.5) * tuftGust * 0.22;
float tuftCurve = mix(tuftT * tuftT, tuftT, tuftPlain);
float tuftRise = tuftT * (1.0 - 0.28 * tuftLean * tuftLean * tuftCurve);
vec2 tuftAcross = vec2(-tuftOut.y, tuftOut.x);
float tuftGone = tuftId < ${PLAIN_BLADES.toFixed(1)} || tuftIsHead ? 1.0 : 1.0 - tuftPlain;
vec3 tuftAt;
tuftAt.xz = tuftOut * tuftBlade.z * tuftRandom(tuftSeed, tuftId + 60.0) + tuftBend * tuftLong * tuftCurve;
tuftAt.y = tuftLong * tuftRise;
vec3 tuftBase = tuftGround[int(tuftLook.w + 0.5)];
float tuftTone = tuftRandom(tuftSeed, 90.0);
vec3 tuftRoot = tuftBase * 0.55;
vec3 tuftTip = tuftBase * mix(vec3(0.9, 1.1, 0.7), vec3(1.5, 1.42, 0.9), tuftTone);
if (tuftKind == 5) tuftTip = tuftBase * vec3(0.66, 0.9, 0.7);
if (tuftKind == 2) tuftTip = mix(tuftTip, ${vec3(EAR_RGB)}, 0.3);
if (tuftIsHead) {
  float isOn = tuftId < tuftHead.x ? 1.0 : 0.0;
  float turn = 1.25664 * tuftPart.x + tuftSeed;
  bool isEar = tuftKind == 2;
  float wide = tuftHead.y * isOn * (0.75 + 0.5 * tuftRandom(tuftSeed, tuftId + 80.0)) * (1.0 + 0.5 * tuftPlain);
  if (tuftPart.x >= 0.0) {
    tuftAt.xz += vec2(cos(turn), sin(turn)) * wide * (isEar ? 0.5 : 1.0);
    tuftAt.y += isEar ? 0.0 : tuftHead.z * 0.8 - 0.75 * wide * dot(vec2(cos(turn), sin(turn)), tuftOut);
  } else {
    tuftAt.y += isEar ? tuftHead.z * isOn : 0.0;
  }
  vec3 bloom = TUFT_BLOOM[int(tuftLook.x / 8.0)];
  vTuftColour = isEar ? ${vec3(EAR_RGB)} : tuftPart.x < 0.0 ? mix(bloom, ${vec3(HEART_RGB)}, 0.75) : bloom;
} else {
  float wide = tuftBlade.y * 0.5 * mix(1.0, 0.55, tuftIsStalk) * tuftGone * (1.0 + 0.7 * tuftPlain);
  tuftAt.xz += tuftAcross * tuftPart.x * wide;
  tuftAt.y *= tuftGone;
  vTuftColour = mix(tuftRoot, tuftTip, pow(tuftPart.y, 0.8));
}
vTuftColour = mix(tuftBase, vTuftColour, smoothstep(0.0, 0.6, tuftUp));
tuftAt = tuftAt * tuftSize * vec3(0.4 + 0.6 * tuftUp, tuftUp, 0.4 + 0.6 * tuftUp) - vec3(0.0, 0.03, 0.0);
transformed = tuftPlace + tuftAt;
`;

interface TuftUniforms {
  readonly tuftGround: { readonly value: THREE.Color[] };
  /** The farthest reach, and where the plain form begins. */
  readonly tuftEnd: { readonly value: THREE.Vector2 };
  readonly tuftTime: { value: number };
}

function tuftMaterial(uniforms: TuftUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const where = "meadow tufts: the shader";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const vertex = [
      ["#include <common>", DECLARATIONS],
      // THE LIGHT OF THE GROUND: a tuft lit by its own faces would stand out
      // as a dark or a white speck, and the shadow's look-up needs a normal.
      [
        "#include <beginnormal_vertex>",
        "\nobjectNormal = vec3(0.0, 1.0, 0.0);",
      ],
      ["#include <begin_vertex>", PLACE],
    ] as const;
    const fragment = [
      ["#include <common>", "\nvarying vec3 vTuftColour;"],
      ["#include <color_fragment>", "\ndiffuseColor.rgb *= vTuftColour;"],
      // UP, from the front and from behind. Not `vNormal`: without an
      // attribute of normals three shades flat and never declares it.
      [
        "#include <normal_fragment_begin>",
        "\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);\nnonPerturbedNormal = normal;",
      ],
    ] as const;
    for (const [anchor, code] of vertex) {
      shader.vertexShader = insertAfterAnchor(
        shader.vertexShader,
        anchor,
        code,
        where,
      );
    }
    for (const [anchor, code] of fragment) {
      shader.fragmentShader = insertAfterAnchor(
        shader.fragmentShader,
        anchor,
        code,
        where,
      );
    }
  };
  material.customProgramCacheKey = () => "meadow-tufts";
  return material;
}

/** The buffers of one draw: as long as its limit, filled from the front. */
function instanced(
  parts: THREE.BufferAttribute,
  index: number[],
  limit: number,
): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute("tuftPart", parts);
  // three asks for positions, and the pass for the ambient occlusion draws
  // with these alone: all in one point, a tuft is nothing there.
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(parts.count * 3), 3),
  );
  const perTuft = (array: Float32Array | Uint8Array, size: number) =>
    new THREE.InstancedBufferAttribute(array, size).setUsage(
      THREE.DynamicDrawUsage,
    );
  geometry.setAttribute("tuftPlace", perTuft(new Float32Array(limit * 3), 3));
  geometry.setAttribute("tuftLook", perTuft(new Uint8Array(limit * 4), 4));
  geometry.instanceCount = 0;
  return geometry;
}

/** How many tufts the last choice draws, and their triangles. */
export interface TuftsDrawn {
  readonly near: number;
  readonly plain: number;
  readonly triangles: number;
}

export class MeadowTuftView {
  readonly object = new THREE.Group();
  private readonly uniforms: TuftUniforms = {
    tuftGround: {
      value: Array.from(
        { length: GROUND_TINT_PALETTE_LENGTH },
        () => new THREE.Color(),
      ),
    },
    tuftEnd: { value: new THREE.Vector2(TUFT_REACH_M, TUFT_PLAIN_M) },
    tuftTime: { value: 0 },
  };
  private readonly material = tuftMaterial(this.uniforms);
  private readonly near: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private readonly plain: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private built: MeadowTufts | undefined;
  private readonly chosenAt = new THREE.Vector3();
  private readonly chosenAlong = new THREE.Vector3();
  private isChosen = false;
  private readonly eye = new THREE.Vector3();
  private readonly along = new THREE.Vector3();

  constructor(parent: THREE.Object3D) {
    const { parts, near, plain } = tuftGeometry();
    const mesh = (index: number[], limit: number) =>
      new THREE.Mesh(instanced(parts, index, limit), this.material);
    this.near = mesh(near, MAX_NEAR_TUFTS);
    this.plain = mesh(plain, MAX_PLAIN_TUFTS);
    this.object.name = "meadow-tufts";
    for (const each of [this.near, this.plain]) {
      each.visible = false;
      // Cut to the picture already, and the geometry has no bounds.
      each.frustumCulled = false;
      each.receiveShadow = true;
      // Nothing to click, nothing to walk into.
      each.userData["cosmetic"] = true;
      each.raycast = () => undefined;
      this.object.add(each);
    }
    parent.add(this.object);
  }

  get drawn(): TuftsDrawn {
    const count = (mesh: THREE.Mesh<THREE.InstancedBufferGeometry>): number =>
      this.object.visible && mesh.visible ? mesh.geometry.instanceCount : 0;
    const [near, plain] = [count(this.near), count(this.plain)];
    const faces = ({ geometry }: THREE.Mesh): number =>
      geometry.index!.count / 3;
    return {
      near,
      plain,
      triangles: near * faces(this.near) + plain * faces(this.plain),
    };
  }

  /**
   * Draws `built`, moved into the frame of now (east, up and north metres);
   * undefined draws none. The same object again moves only.
   */
  show(
    built: MeadowTufts | undefined,
    shift?: { readonly x: number; readonly y: number; readonly up: number },
  ): void {
    if (built !== this.built) {
      this.built = built;
      this.isChosen = false;
    }
    if (shift !== undefined) {
      this.object.position.set(shift.x, shift.up, -shift.y);
    }
  }

  /**
   * Once per frame, before it is drawn. `isWanted`: whether the painted ground
   * is there to stand on. `groundColour` writes the linear colour the paint has
   * now for a value of the tint's palette. `seconds` is the wind's clock: the
   * same number again and nothing moves.
   */
  follow(
    camera: THREE.PerspectiveCamera,
    isWanted: boolean,
    groundColour: (value: number, to: THREE.Color) => void,
    seconds: number,
  ): void {
    this.object.visible = isWanted && this.built !== undefined;
    if (!this.object.visible) return;
    this.uniforms.tuftTime.value = seconds;
    this.uniforms.tuftGround.value.forEach((colour, value) => {
      groundColour(value, colour);
    });
    this.object.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    camera.getWorldPosition(this.eye);
    camera.getWorldDirection(this.along);
    this.object.worldToLocal(this.eye);
    if (
      this.isChosen &&
      this.chosenAt.distanceTo(this.eye) < STEP_M &&
      this.chosenAlong.dot(this.along) > STEP_COS
    ) {
      return;
    }
    this.isChosen = true;
    this.chosenAt.copy(this.eye);
    this.chosenAlong.copy(this.along);
    this.choose(this.built!, camera);
  }

  /** Writes the tufts in the picture into the two draws, the close ones first. */
  private choose(
    { tufts, blocks }: MeadowTufts,
    camera: THREE.PerspectiveCamera,
  ): void {
    const { eye, along } = this;
    const near = new TuftWriter(this.near.geometry, MAX_NEAR_TUFTS);
    const plain = new TuftWriter(this.plain.geometry, MAX_PLAIN_TUFTS);
    // A CONE round the picture's corners: cheaper than its six planes.
    const halfV = THREE.MathUtils.degToRad(camera.fov / 2);
    const tan = Math.tan(halfV) * Math.hypot(1, camera.aspect);
    const turn = Math.atan(tan) + Math.acos(STEP_COS);
    const isSeen = (
      dx: number,
      dy: number,
      dz: number,
      growM: number,
    ): boolean => {
      const ahead = dx * along.x + dy * along.y + dz * along.z;
      const away = Math.hypot(dx, dy, dz);
      if (away < growM) return true;
      // Past a right angle the cone is the whole of space before the eye.
      if (turn >= Math.PI / 2) return ahead > -growM;
      const aside = Math.sqrt(Math.max(0, away * away - ahead * ahead));
      return aside * Math.cos(turn) - ahead * Math.sin(turn) < growM;
    };
    const close: { readonly at: number; readonly away: number }[] = [];
    const half = TUFT_BLOCK_M / 2;
    for (let at = 0; at < blocks.length; at += TUFT_BLOCK_FIELDS) {
      const high = blocks[at + 3]! / 2;
      const dx = blocks[at]! + half - eye.x;
      const dy = blocks[at + 1]! + high - eye.y;
      const dz = blocks[at + 2]! - half - eye.z;
      const radius = Math.hypot(half, half, high);
      const away = Math.hypot(dx, dy, dz) - radius;
      if (away > TUFT_REACH_M + STEP_M) continue;
      if (isSeen(dx, dy, dz, radius + MARGIN_M)) close.push({ at, away });
    }
    // THE CLOSE ONES FIRST: a limit then cuts what is small anyway.
    close.sort((a, b) => a.away - b.away);
    for (const { at } of close) {
      const [west, low, minusSouth, , first, count] = blocks.subarray(
        at,
        at + TUFT_BLOCK_FIELDS,
      ) as unknown as number[];
      const end = (first! + count!) * TUFT_FIELDS;
      for (let i = first! * TUFT_FIELDS; i < end; i += TUFT_FIELDS) {
        const x = west! + ((tufts[i]! + 0.5) / 256) * TUFT_BLOCK_M;
        const z = minusSouth! - ((tufts[i + 1]! + 0.5) / 256) * TUFT_BLOCK_M;
        const y =
          low! + (tufts[i + 2]! + 256 * tufts[i + 3]!) * TUFT_HEIGHT_UNIT_M;
        const [dx, dy, dz] = [x - eye.x, y - eye.y, z - eye.z];
        const away = Math.hypot(dx, dy, dz);
        if (away > tuftReachM(tufts[i + 4]!, tufts[i + 6]!) + STEP_M) continue;
        if (!isSeen(dx, dy, dz, MARGIN_M / 3)) continue;
        // ON BOTH SIDES of the limit the two forms look the same.
        const to = away < TUFT_PLAIN_M + STEP_M ? near : plain;
        to.add(x, y, z, tufts, i + 4);
      }
    }
    this.near.visible = near.finish() > 0;
    this.plain.visible = plain.finish() > 0;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.near.geometry.dispose();
    this.plain.geometry.dispose();
    this.material.dispose();
  }
}

/** How far a tuft is seen, metres: the shader's own rule. */
function tuftReachM(kindAndBloom: number, seed: number): number {
  const kind = kindAndBloom % 8;
  const wave = Math.sin(seed * 12.9898 + 7 * 78.233) * 437.5453;
  const share = wave - Math.floor(wave);
  const isShort = kind === 0 || kind === 3;
  return TUFT_REACH_M * (isShort ? 0.55 : 1) * (0.5 + 0.5 * share);
}

/** Fills the instances of one draw from the front, up to its limit. */
class TuftWriter {
  private count = 0;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly limit: number;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;

  constructor(geometry: THREE.InstancedBufferGeometry, limit: number) {
    this.geometry = geometry;
    this.limit = limit;
    this.place = geometry.getAttribute(
      "tuftPlace",
    ) as THREE.InstancedBufferAttribute;
    this.look = geometry.getAttribute(
      "tuftLook",
    ) as THREE.InstancedBufferAttribute;
  }

  add(x: number, y: number, z: number, from: Uint8Array, at: number): void {
    const { count, limit } = this;
    if (count >= limit) return;
    this.place.setXYZ(count, x, y, z);
    this.look.array.set(from.subarray(at, at + 4), count * 4);
    this.count += 1;
  }

  finish(): number {
    const { count, geometry } = this;
    geometry.instanceCount = count;
    for (const attribute of [this.place, this.look]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    return count;
  }
}
