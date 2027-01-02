/**
 * Draws the small models of a city near the camera (`mesh/near-models.ts`):
 * thousands of copies of dozens of models in a handful of draws.
 *
 * ONE DRAW FOR MODELS OF ONE SIZE, NOT ONE FOR EACH MODEL. Instances share one
 * geometry, so models would need a draw each. Here the geometry is empty: the
 * vertex shader reads the corners of the copy's own model from a texture. A
 * draw has as many corners as its largest model, so models are sorted into
 * sizes, each twice the one before.
 *
 * NOTHING POPS: over the last quarter of its reach a copy shrinks into its
 * foot, and a crowd over its limit draws the reach in, for all of it alike.
 *
 * @see near-model-layer.ts.md
 */

import * as THREE from "three";

import {
  COPY_TINT,
  NEAR_COPY_FIELDS,
  NEAR_CORNER_FIELDS,
  type NearModels,
} from "../mesh/near-models.js";
import { uploadPrefix } from "./instance-buffers.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/** The camera moves this far before the copies are chosen again, metres. */
export const NEAR_MODEL_STEP_M = 6;

/** So far it moves before the page is told to draw the shadows again, metres. */
const SHADOW_STEP_M = 24;

/** Where a copy begins to shrink, as a share of its reach. */
const SHRINK_FROM = 0.75;

/** The corners of the smallest draw: 32 triangles. */
const SMALLEST = 96;

/** Corners in a row of the texture, two texels each. */
const ROW = 512;

/** What the last choice draws. */
export interface NearModelsDrawn {
  readonly copies: number;
  /** Of the models themselves, without the empty ones that fill a draw up. */
  readonly triangles: number;
  readonly draws: number;
}

export interface NearModelLayer {
  /** Add it where the city's frame is. */
  readonly object: THREE.Group;
  /** Draws these from the next `follow` on; undefined draws none. */
  show(models: NearModels | undefined): void;
  /**
   * Once per frame, before it is drawn: `eye` in the frame of `object`.
   * `withRoads`: whether what stands on roads is drawn. True when the page
   * must draw its shadow maps again.
   */
  follow(eye: THREE.Vector3, withRoads?: boolean): boolean;
  /** A factor on all colours, for a page that brightens its city. */
  setGain(gain: number): void;
  readonly drawn: NearModelsDrawn;
  dispose(): void;
}

const HEAD = `
uniform highp sampler2D copyCorners;
uniform vec3 copyEye;
attribute vec4 copyPlace;
attribute vec3 copySize;
attribute vec3 copyRun;
attribute vec4 copyTint;
varying vec3 vCopyColour;
vec4 copyTexel(int part) {
  int i = (int(copyRun.x) + gl_VertexID) * 2 + part;
  return texelFetch(copyCorners, ivec2(i % ${String(ROW * 2)}, i / ${String(ROW * 2)}), 0);
}
vec3 copyTurn(vec3 v) {
  float c = cos(copyPlace.w), s = sin(copyPlace.w);
  return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
}`;

/** Each face has its own normal: smooth shading of it is flat. */
const NORMAL = `
objectNormal = copyTurn(copyTexel(1).xyz / copySize);`;

/**
 * Corners the model does not have all lie in its foot, where they make no
 * triangle. MEASURED FROM THE EYE THE PAGE GIVES: in a shadow map the camera
 * is the sun.
 */
const placed = (isShown: string): string => `
vec4 copyCorner = copyTexel(0);
float copyGrown = 1.0 - smoothstep(${String(SHRINK_FROM)} * copyRun.z, copyRun.z, distance(copyPlace.xyz, copyEye));
transformed = copyPlace.xyz;
if (gl_VertexID < int(copyRun.y)${isShown}) transformed += copyTurn(copyCorner.xyz * copySize * copyGrown);`;

const COLOUR = `
vCopyColour = copyCorner.w == ${COPY_TINT.toFixed(1)}
  ? copyTint.rgb
  : mod(floor(copyCorner.w / vec3(65536.0, 256.0, 1.0)), 256.0) / 255.0;`;

interface Uniforms {
  readonly copyCorners: { value: THREE.DataTexture | null };
  readonly copyEye: { value: THREE.Vector3 };
}

/** Patches each `[anchor, code]` into a shader. */
const patched = (
  source: string,
  where: string,
  parts: readonly (readonly [anchor: string, code: string])[],
): string =>
  parts.reduce(
    (text, [anchor, code]) => insertAfterAnchor(text, anchor, code, where),
    source,
  );

function copyMaterial(uniforms: Uniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patched(
      shader.vertexShader,
      "near models: the vertex shader",
      [
        ["#include <common>", HEAD],
        ["#include <beginnormal_vertex>", NORMAL],
        ["#include <begin_vertex>", placed("") + COLOUR],
      ],
    );
    shader.fragmentShader = patched(
      shader.fragmentShader,
      "near models: the fragment shader",
      [
        ["#include <common>", "\nvarying vec3 vCopyColour;"],
        ["#include <color_fragment>", "\ndiffuseColor.rgb *= vCopyColour;"],
      ],
    );
  };
  material.customProgramCacheKey = () => "near-models";
  return material;
}

/** What the shadow maps are drawn with: the same places, casters only. */
function shadowMaterial(uniforms: Uniforms): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patched(
      shader.vertexShader,
      "near models: the shadow's vertex shader",
      [
        ["#include <common>", HEAD],
        ["#include <begin_vertex>", placed(" && copyTint.a > 0.5")],
      ],
    );
  };
  material.customProgramCacheKey = () => "near-models-shadow";
  return material;
}

/** Two texels for each corner: its place and colour, and its face's normal. */
function cornerTexture(corners: Float32Array): THREE.DataTexture {
  const count = corners.length / NEAR_CORNER_FIELDS;
  const rows = Math.max(1, Math.ceil(count / ROW));
  const texels = new Float32Array(rows * ROW * 8);
  const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3()) as [
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
  ];
  for (let i = 0; i < count; i += 3) {
    [a, b, c].forEach((p, k) =>
      p.fromArray(corners, (i + k) * NEAR_CORNER_FIELDS),
    );
    b.sub(a);
    c.sub(a);
    const normal = b.cross(c).normalize();
    // A sliver has no direction of its own.
    if (normal.lengthSq() === 0) normal.set(0, 1, 0);
    for (let k = i; k < i + 3; k += 1) {
      const at = k * NEAR_CORNER_FIELDS;
      texels.set(corners.subarray(at, at + NEAR_CORNER_FIELDS), k * 8);
      normal.toArray(texels, k * 8 + 4);
    }
  }
  const texture = new THREE.DataTexture(
    texels,
    ROW * 2,
    rows,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  texture.needsUpdate = true;
  return texture;
}

/** The draw a model of `count` corners belongs to, by its number of corners. */
const sizeOf = (count: number): number =>
  SMALLEST * 2 ** Math.max(0, Math.ceil(Math.log2(count / SMALLEST)));

/** The buffers of one draw, one item for each copy. */
const COPY_BUFFERS = [
  ["copyPlace", 4],
  ["copySize", 3],
  ["copyRun", 3],
  ["copyTint", 4],
] as const;

type DrawMesh = THREE.Mesh<
  THREE.InstancedBufferGeometry,
  THREE.MeshStandardMaterial
>;

/** Buffers for `room` copies, the earlier ones off the card. */
function giveRoom(geometry: THREE.InstancedBufferGeometry, room: number): void {
  geometry.dispose();
  for (const [name, fields] of COPY_BUFFERS) {
    const isTint = name === "copyTint";
    const array = new (isTint ? Uint8Array : Float32Array)(room * fields);
    geometry.setAttribute(
      name,
      new THREE.InstancedBufferAttribute(array, fields, isTint).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
  }
}

function drawMesh(
  corners: number,
  material: THREE.MeshStandardMaterial,
  shadow: THREE.MeshDepthMaterial,
): DrawMesh {
  const geometry = new THREE.InstancedBufferGeometry();
  // three counts the corners by it; the shader has its own places.
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(corners * 3), 3),
  );
  geometry.instanceCount = 0;
  giveRoom(geometry, 64);
  const mesh: DrawMesh = new THREE.Mesh(geometry, material);
  mesh.name = `near-models-${String(corners / 3)}`;
  mesh.customDepthMaterial = shadow;
  mesh.visible = false;
  // Cut to what is close already.
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  // Nothing to click, nothing to walk into.
  mesh.userData["cosmetic"] = true;
  mesh.raycast = () => undefined;
  return mesh;
}

/** One choice: the copies of every draw, and how much they are. */
interface Choice {
  readonly bySize: ReadonlyMap<number, readonly number[]>;
  /** The reach of each kind, drawn in where it is crowded, metres. */
  readonly reachM: readonly number[];
}

/**
 * The copies close to `eye`, at most as many of each kind as it allows. Those
 * that come into reach before the next choice are among them.
 */
function chooseCopies(
  { kinds, models, places, modelOf }: NearModels,
  eye: THREE.Vector3,
  withRoads: boolean,
): Choice {
  // THE SHARE OF ITS REACH at which a copy is first wanted.
  const close = kinds.map(() => [] as { copy: number; share: number }[]);
  for (let copy = 0; copy < modelOf.length; copy += 1) {
    const at = copy * NEAR_COPY_FIELDS;
    const { kind } = models[modelOf[copy]!]!;
    const { reachM, isOnRoad } = kinds[kind]!;
    const away = Math.hypot(
      places[at]! - eye.x,
      places[at + 1]! - eye.y,
      places[at + 2]! - eye.z,
    );
    const share = (away - NEAR_MODEL_STEP_M) / reachM;
    if (share > 1 || (isOnRoad === true && !withRoads)) continue;
    close[kind]!.push({ copy, share });
  }
  const bySize = new Map<number, number[]>();
  const reaches = close.map((all, kind) => {
    const { most, reachM } = kinds[kind]!;
    const isCrowd = all.length > most;
    if (isCrowd) all.sort((p, q) => p.share - q.share);
    for (const { copy } of isCrowd ? all.slice(0, most) : all) {
      const size = sizeOf(models[modelOf[copy]!]!.count);
      const draw = bySize.get(size);
      if (draw === undefined) bySize.set(size, [copy]);
      else draw.push(copy);
    }
    if (!isCrowd) return reachM;
    // SEEN UP TO THE FIRST ONE LEFT OUT, as near as it can come before the next
    // choice. A crowd all within a few steps is rather cut than not seen.
    const nearestM = all[Math.floor(most)]!.share * reachM;
    const awayM = nearestM + NEAR_MODEL_STEP_M;
    return Math.max(nearestM, awayM / 2, 0.1);
  });
  return { bySize, reachM: reaches };
}

/** Writes `copies` into the buffers of a draw and bounds them. */
function fill(
  { geometry }: DrawMesh,
  copies: readonly number[],
  { kinds, models, places, modelOf, tints }: NearModels,
  reachM: readonly number[],
): void {
  const room = geometry.getAttribute("copyPlace").count;
  if (room < copies.length) giveRoom(geometry, Math.ceil(copies.length * 1.5));
  const [place, size, run, tint] = COPY_BUFFERS.map(
    ([name]) => geometry.getAttribute(name) as THREE.InstancedBufferAttribute,
  ) as [
    THREE.InstancedBufferAttribute,
    THREE.InstancedBufferAttribute,
    THREE.InstancedBufferAttribute,
    THREE.InstancedBufferAttribute,
  ];
  const box = new THREE.Box3();
  const foot = new THREE.Vector3();
  copies.forEach((copy, i) => {
    const at = copy * NEAR_COPY_FIELDS;
    const { kind, first, count } = models[modelOf[copy]!]!;
    place.array.set(places.subarray(at, at + 4), i * 4);
    size.array.set(places.subarray(at + 4, at + 7), i * 3);
    run.array.set([first, count, reachM[kind]!], i * 3);
    tint.array.set(tints.subarray(copy * 3, copy * 3 + 3), i * 4);
    tint.array[i * 4 + 3] = kinds[kind]!.castsShadow === true ? 255 : 0;
    box.expandByPoint(foot.fromArray(places, at));
  });
  for (const buffer of [place, size, run, tint]) {
    uploadPrefix(buffer, copies.length);
  }
  geometry.instanceCount = copies.length;
  // Feet only: for a page that fits its shadows round what casts them.
  geometry.boundingBox = box;
}

export function createNearModelLayer(): NearModelLayer {
  const object = new THREE.Group();
  object.name = "near-models";
  // The pass for ambient occlusion has a shader of its own, which would draw
  // none of this in its place.
  object.userData["aoNormals"] = false;
  const uniforms: Uniforms = {
    copyCorners: { value: null },
    copyEye: { value: new THREE.Vector3() },
  };
  const material = copyMaterial(uniforms);
  const shadow = shadowMaterial(uniforms);
  /** One for each size of model so far: held, so no shader is linked twice. */
  const draws = new Map<number, DrawMesh>();
  let models: NearModels | undefined;
  let chosen: { eye: THREE.Vector3; withRoads: boolean } | undefined;
  let shadowsAt: THREE.Vector3 | undefined;
  let drawn: NearModelsDrawn = { copies: 0, triangles: 0, draws: 0 };
  let castsNow = false;
  /** Whether the shadow maps were last drawn with copies in them. */
  let isInShadows = false;

  /** Whether the shadow maps no longer show what the last choice draws. */
  const areShadowsOld = (eye: THREE.Vector3): boolean => {
    if (!castsNow && !isInShadows) return false;
    const isNear =
      shadowsAt !== undefined && shadowsAt.distanceTo(eye) < SHADOW_STEP_M;
    if (castsNow && isInShadows && isNear) return false;
    shadowsAt = eye.clone();
    isInShadows = castsNow;
    return true;
  };

  const choose = (from: NearModels, eye: THREE.Vector3, withRoads: boolean) => {
    const { bySize, reachM } = chooseCopies(from, eye, withRoads);
    const now = { copies: 0, triangles: 0, draws: 0 };
    castsNow = false;
    for (const [size, mesh] of draws) {
      const copies = bySize.get(size);
      mesh.visible = copies !== undefined;
      mesh.geometry.instanceCount = 0;
      if (copies === undefined) continue;
      fill(mesh, copies, from, reachM);
      now.draws += 1;
      now.copies += copies.length;
      for (const copy of copies) {
        const { kind, count } = from.models[from.modelOf[copy]!]!;
        now.triangles += count / 3;
        castsNow ||= from.kinds[kind]!.castsShadow === true;
      }
    }
    drawn = now;
  };

  const show = (next: NearModels | undefined): void => {
    if (next === models) return;
    models = next;
    chosen = undefined;
    shadowsAt = undefined;
    uniforms.copyCorners.value?.dispose();
    uniforms.copyCorners.value =
      next === undefined ? null : cornerTexture(next.corners);
    for (const mesh of draws.values()) mesh.visible = false;
    drawn = { copies: 0, triangles: 0, draws: 0 };
    for (const { count } of next?.models ?? []) {
      const size = sizeOf(count);
      if (count === 0 || draws.has(size)) continue;
      const mesh = drawMesh(size, material, shadow);
      draws.set(size, mesh);
      object.add(mesh);
    }
  };

  return {
    object,
    show,
    follow(eye, withRoads = true) {
      uniforms.copyEye.value.copy(eye);
      if (
        chosen !== undefined &&
        chosen.withRoads === withRoads &&
        chosen.eye.distanceTo(eye) < NEAR_MODEL_STEP_M
      ) {
        return false;
      }
      // Roads switched: what stood on them has left its shadow behind.
      if (chosen?.withRoads !== withRoads) shadowsAt = undefined;
      chosen = { eye: eye.clone(), withRoads };
      if (models === undefined) castsNow = false;
      else choose(models, eye, withRoads);
      return areShadowsOld(eye);
    },
    setGain(gain) {
      material.color.setScalar(gain);
    },
    get drawn() {
      return drawn;
    },
    dispose() {
      object.removeFromParent();
      for (const { geometry } of draws.values()) geometry.dispose();
      draws.clear();
      object.clear();
      material.dispose();
      shadow.dispose();
      uniforms.copyCorners.value?.dispose();
      models = undefined;
    },
  };
}
