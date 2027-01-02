/**
 * Draws the traffic of a city round the camera: cars, buses and cyclists that
 * drive, the cars along the kerb, their shadows, and their lamps at night.
 *
 * THREE DRAWS, whatever there is: the near vehicles, the far ones, and what
 * they put on the ground. Every kind of vehicle is a row of one small table
 * the vertex shader reads, so a street of ten kinds costs what one does.
 *
 * @see traffic-layer.ts.md
 */

import * as THREE from "three";

import type { CityTraffic } from "../mesh/city-traffic.js";
import { PARKED_FIELDS } from "../mesh/parked-cars.js";
import {
  createTrafficFlow,
  MOVING_FIELDS,
  type TrafficFlow,
} from "../mesh/traffic-flow.js";
import { vehicleColours } from "../mesh/vehicle-colours.js";
import { VEHICLE_KINDS, VEHICLE_SIZE_M } from "../mesh/vehicle-kinds.js";
import { uploadPrefix } from "./instance-buffers.js";
import { insertAfterAnchor } from "./shader-anchor.js";
import { PAINT, vehicleTable } from "./vehicle-models.js";

/** The most vehicles drawn with all their faces, and how near they are. */
const NEAR_MOST = 64;
const NEAR_M = 95;
/** The most drawn simply, and how far they are seen, metres. */
const FAR_MOST = 420;
const FAR_M = 430;
/** What lies on the ground under them is seen so far, metres. */
const GROUND_M = 230;
const GROUND_MOST = 260;
/** Over this last part of its way a vehicle dissolves. */
const FADE_FROM = 0.86;
/** At night a part of the traffic stays at home. */
const NIGHT_SHARE = 0.55;

/** What the layer needs to know of a frame. */
export interface TrafficFrame {
  readonly camera: THREE.Camera;
  /** The clock of the page, milliseconds. */
  readonly atMs: number;
  /** Nobody wants movement: everything stands where it is. */
  readonly isStill?: boolean;
  /** Whether the roads are drawn. Default true. */
  readonly withRoads?: boolean;
}

export interface TrafficDrawn {
  readonly near: number;
  readonly far: number;
  readonly moving: number;
  readonly triangles: number;
  readonly draws: number;
}

export interface TrafficLayer {
  readonly object: THREE.Object3D;
  /** Draws `traffic`; undefined draws none. The same object again is free. */
  show(traffic: CityTraffic | undefined): void;
  /** Once per frame, before it is drawn. */
  follow(frame: TrafficFrame): void;
  /** The unit vector to the sun: shadows by day, lamps at night. */
  setSun(x: number, y: number, z: number): void;
  /** A factor on all colours, for a page that brightens its city. */
  setGain(gain: number): void;
  /** Whether something in the picture just drawn moves. */
  readonly moves: boolean;
  readonly drawn: TrafficDrawn;
  dispose(): void;
}

const PLACE_HEAD = /* glsl */ `
attribute vec4 vehPlace;
attribute vec4 vehTilt;
vec3 vehPut(vec3 p) {
  // BY THE SLOPE, not by an angle: so each wheel stands at its own height.
  p.y += p.x * vehTilt.y - p.z * vehTilt.x;
  float c = cos(vehPlace.w), s = sin(vehPlace.w);
  return vehPlace.xyz + vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}`;

const modelHead = (corners: number): string => /* glsl */ `
${PLACE_HEAD}
uniform highp sampler2D vehTable;
attribute vec4 vehFirst;
attribute vec4 vehSecond;
varying vec3 vVehRgb;
varying vec2 vVehLook;
vec3 vehSkin(float s) {
  return s < 0.45 ? vec3(0.76, 0.46, 0.29) : s < 0.7 ? vec3(0.55, 0.27, 0.14) : s < 0.86 ? vec3(0.27, 0.11, 0.05) : vec3(0.1, 0.04, 0.02);
}
// A leg from the hip to a foot that turns with the pedal.
vec3 vehLeg(vec3 p, float down, float turn) {
  vec2 hip = vec2(0.95, 0.14);
  vec2 foot = vec2(0.33, 0.02) + 0.165 * vec2(cos(turn), -sin(turn));
  vec2 middle = (hip + foot) / 2.0, along = foot - hip;
  float bend = sqrt(max(0.0, 0.17 - dot(along, along) / 4.0));
  vec2 knee = middle + bend * normalize(vec2(-along.y, along.x)) * sign(along.x);
  vec2 at = down < 0.5 ? mix(hip, knee, down * 2.0) : mix(knee, foot, down * 2.0 - 1.0);
  return vec3(p.x, at.x, at.y + p.z);
}
const int VEH_CORNERS = ${String(corners)};`;

/** Puts a corner of the table in its place and finds its paint. */
const MODEL_PLACE = /* glsl */ `
vec4 vehCorner = texelFetch(vehTable, ivec2(gl_VertexID % VEH_CORNERS, int(vehTilt.z)), 0);
vec3 vehAt = vehCorner.xyz;
float vehPaint = vehCorner.w;
bool vehIsLeg = vehPaint < -9.0;
bool vehIsRider = vehTilt.z > ${(VEHICLE_KINDS.indexOf("bicycle") - 0.5).toFixed(1)};
if (vehIsLeg) {
  bool isRight = vehPaint < -12.5;
  vehAt = vehLeg(vehAt, vehPaint + (isRight ? 14.0 : 12.0), vehSecond.w + (isRight ? 3.14159 : 0.0));
} else if (!vehIsRider) {
  // NO TWO ALIKE: a little longer, a little higher.
  vehAt.yz *= 1.0 + (vec2(fract(vehSecond.w * 7.0), fract(vehSecond.w * 13.0)) - 0.5) * vec2(0.06, 0.05);
}
transformed = vehPut(vehAt);
vVehLook = vec2(0.0, vehTilt.w);
vVehRgb = vehFirst.rgb;
if (vehPaint >= 0.0) vVehRgb = pow(mod(floor(vehPaint / vec3(65536.0, 256.0, 1.0)), 256.0) / 255.0, vec3(2.2));
else if (vehIsLeg || vehPaint == ${PAINT.second.toFixed(1)}) vVehRgb = vehSecond.rgb;
else if (vehPaint == ${PAINT.skin.toFixed(1)}) vVehRgb = vehSkin(fract(vehSecond.r * 91.7 + vehFirst.g * 57.3));
else if (vehPaint == ${PAINT.head.toFixed(1)}) { vVehRgb = vec3(0.36, 0.42, 0.48); vVehLook.x = vehFirst.w > 0.25 ? 1.0 : 0.0; }
else if (vehPaint == ${PAINT.tail.toFixed(1)}) { vVehRgb = vec3(0.3, 0.012, 0.01); vVehLook.x = vehFirst.w > 0.75 ? 3.0 : vehFirst.w > 0.25 ? 2.0 : 0.0; }
else if (vehPaint == ${PAINT.glass.toFixed(1)}) { vVehRgb = vec3(0.03, 0.038, 0.045); vVehLook.x = 4.0; }`;

/** A regular sieve of 16 steps: what is drawn of a thing that dissolves. */
const SIEVE = /* glsl */ `
float vehSieve() {
  vec2 p = floor(mod(gl_FragCoord.xy, 4.0));
  vec2 a = mod(p, 2.0), b = floor(p / 2.0);
  return (4.0 * mod(2.0 * a.x + 3.0 * a.y, 4.0) + mod(2.0 * b.x + 3.0 * b.y, 4.0) + 0.5) / 16.0;
}`;

interface Uniforms {
  readonly vehNight: { value: number };
  readonly vehSun: { value: THREE.Vector3 };
}

/** The material of all vehicles: lit face by face, dissolving, with lamps. */
function vehicleMaterial(
  uniforms: Uniforms,
  table: THREE.DataTexture,
  corners: number,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.5,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { vehTable: { value: table } });
    const where = "traffic: the vertex shader";
    let vertex = insertAfterAnchor(
      shader.vertexShader,
      "#include <common>",
      modelHead(corners),
      where,
    );
    // The faces are lit by their own slope; the shadow's look-up needs one.
    vertex = insertAfterAnchor(
      vertex,
      "#include <beginnormal_vertex>",
      "\nobjectNormal = vec3(0.0, 1.0, 0.0);",
      where,
    );
    shader.vertexShader = insertAfterAnchor(
      vertex,
      "#include <begin_vertex>",
      MODEL_PLACE,
      where,
    );
    const inFragment = "traffic: the fragment shader";
    let fragment = insertAfterAnchor(
      shader.fragmentShader,
      "#include <common>",
      `\nvarying vec3 vVehRgb;\nvarying vec2 vVehLook;\nuniform float vehNight;${SIEVE}`,
      inFragment,
    );
    fragment = insertAfterAnchor(
      fragment,
      "#include <color_fragment>",
      "\nif (vVehLook.y <= vehSieve()) discard;\ndiffuseColor.rgb *= vVehRgb;",
      inFragment,
    );
    fragment = insertAfterAnchor(
      fragment,
      "#include <roughnessmap_fragment>",
      "\nif (vVehLook.x > 3.5) roughnessFactor = 0.12;",
      inFragment,
    );
    shader.fragmentShader = insertAfterAnchor(
      fragment,
      "#include <emissivemap_fragment>",
      /* glsl */ `
if (vVehLook.x > 0.5 && vVehLook.x < 3.5) {
  bool isHead = vVehLook.x < 1.5, isBraking = vVehLook.x > 2.5;
  // WHO BRAKES shows it by day as well.
  totalEmissiveRadiance += isHead ? vec3(1.0, 0.93, 0.78) * 2.6 * vehNight
    : vec3(0.9, 0.05, 0.03) * (isBraking ? 0.7 + 0.9 * vehNight : 0.8 * vehNight);
}`,
      inFragment,
    );
  };
  material.customProgramCacheKey = () => `city-traffic-${String(corners)}`;
  return material;
}

/**
 * What a vehicle puts on the ground: its shadow, as the box it is throws it,
 * and the light of its lamps. One square serves both, worked out per pixel.
 */
function groundMaterial(uniforms: Uniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    // LIGHT IS ADDED and shadow laid over, in one draw.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${PLACE_HEAD}
attribute vec4 vehSize;
uniform vec3 vehSun;
uniform float vehNight;
varying vec2 vAt;
varying vec2 vHalf;
varying vec2 vDraw;
varying vec2 vSeen;
void main() {
  // A LOW SUN throws no shadow across the whole street.
  float up = max(vehSun.y, 0.3);
  vec2 away = -vehSun.xz / up * vehSize.z * step(0.0, vehSun.y);
  float c = cos(vehPlace.w), s = sin(vehPlace.w);
  vDraw = vec2(c * away.x + s * away.y, -s * away.x + c * away.y);
  vHalf = vehSize.xy;
  vSeen = vec2(vehTilt.w, vehSize.w * vehNight);
  vec2 low = -vHalf - 0.4 + min(vDraw, 0.0);
  vec2 high = vHalf + 0.4 + max(vDraw, 0.0);
  if (vSeen.y > 0.01) {
    low = min(low, vec2(-3.6, -vHalf.y - 15.0));
    high.x = max(high.x, 3.6);
  }
  vAt = mix(low, high, position.xy);
  vec4 mvPosition = modelViewMatrix * vec4(vehPut(vec3(vAt.x, 0.03, vAt.y)), 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vAt;
varying vec2 vHalf;
varying vec2 vDraw;
varying vec2 vSeen;
uniform vec3 vehSun;
void main() {
  #include <logdepthbuf_fragment>
  // Dark right under it, whatever the sun does.
  vec2 rim = smoothstep(vec2(-0.35), vec2(0.3), vHalf - abs(vAt));
  float under = rim.x * rim.y;
  float thrown = 0.0;
  if (vehSun.y > 0.0) {
    // How much of the way from the sun lies inside its box.
    vec2 d = vDraw + vec2(1e-4);
    vec2 a = (vAt - vHalf) / d, b = (vAt + vHalf) / d;
    vec2 near = min(a, b), far = max(a, b);
    float from = max(max(near.x, near.y), 0.0), to = min(min(far.x, far.y), 1.0);
    thrown = smoothstep(-0.05, 0.25, (to - from) * length(d)) * smoothstep(0.0, 0.12, vehSun.y);
  }
  float dark = max(under * 0.55, thrown * 0.4) * vSeen.x;
  float ahead = (-vAt.y - vHalf.y) / 15.0;
  float lit = 0.0;
  if (vSeen.y > 0.01 && ahead > 0.0 && ahead < 1.0) {
    float wide = 0.9 + 2.7 * ahead;
    lit = (1.0 - smoothstep(0.3, 1.0, abs(vAt.x) / wide)) * smoothstep(0.0, 0.1, ahead) * pow(1.0 - ahead, 1.7);
  }
  gl_FragColor = vec4(vec3(1.0, 0.88, 0.66) * lit * 0.24 * vSeen.y * vSeen.x, dark);
  #include <colorspace_fragment>
}`,
  });
}

type Mesh = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;

/** An instanced mesh of `corners` corners with room for `most`. */
function instanced(
  position: THREE.BufferAttribute,
  index: readonly number[] | undefined,
  buffers: readonly (readonly [name: string, fields: number])[],
  most: number,
  material: THREE.Material,
): Mesh {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", position);
  if (index) geometry.setIndex([...index]);
  for (const [name, fields] of buffers) {
    geometry.setAttribute(
      name,
      new THREE.InstancedBufferAttribute(
        new Float32Array(most * fields),
        fields,
      ).setUsage(THREE.DynamicDrawUsage),
    );
  }
  geometry.instanceCount = 0;
  const mesh: Mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  // Cut to what is in the picture already.
  mesh.frustumCulled = false;
  // Nothing to click, nothing to walk into.
  mesh.userData["cosmetic"] = true;
  mesh.raycast = () => undefined;
  return mesh;
}

const MODEL_BUFFERS = [
  ["vehPlace", 4],
  ["vehTilt", 4],
  ["vehFirst", 4],
  ["vehSecond", 4],
] as const;
const GROUND_BUFFERS = [
  ["vehPlace", 4],
  ["vehTilt", 4],
  ["vehSize", 4],
] as const;

/** A vehicle of this frame: which one, how far away, how much of it. */
interface Candidate {
  readonly isMoving: boolean;
  readonly at: number;
  readonly awayM: number;
}

class Layer implements TrafficLayer {
  readonly object = new THREE.Group();
  private readonly uniforms: Uniforms = {
    vehNight: { value: 0 },
    vehSun: { value: new THREE.Vector3(0.4, 0.8, 0.4) },
  };
  private readonly textures: THREE.DataTexture[] = [];
  private readonly triangles: readonly (readonly number[])[];
  private readonly near: Mesh;
  private readonly far: Mesh;
  private readonly ground: Mesh;
  private traffic: CityTraffic | undefined;
  private flow: TrafficFlow | undefined;
  /** First and second colour of each parked car, six numbers. */
  private parkedRgb = new Float32Array(0);
  private readonly movingRgb = new Map<number, readonly number[]>();
  private lastMs: number | undefined;
  private readonly eye = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly rgb = new THREE.Color();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1);
  moves = false;
  drawn: TrafficDrawn = { near: 0, far: 0, moving: 0, triangles: 0, draws: 0 };

  constructor() {
    this.object.name = "city-traffic";
    // The pass for ambient occlusion has a shader of its own, which would draw
    // none of this in its place.
    this.object.userData["aoNormals"] = false;
    const tables = [vehicleTable(false), vehicleTable(true)];
    this.triangles = tables.map(({ triangles }) => triangles);
    const [near, far] = tables.map(({ values, corners }, i) => {
      const texture = new THREE.DataTexture(
        values,
        corners,
        VEHICLE_KINDS.length,
        THREE.RGBAFormat,
        THREE.FloatType,
      );
      texture.needsUpdate = true;
      this.textures.push(texture);
      const mesh = instanced(
        // three counts the corners by it; the shader has its own places.
        new THREE.BufferAttribute(new Float32Array(corners * 3), 3),
        undefined,
        MODEL_BUFFERS,
        i === 0 ? NEAR_MOST : FAR_MOST,
        vehicleMaterial(this.uniforms, texture, corners),
      );
      mesh.receiveShadow = true;
      return mesh;
    }) as [Mesh, Mesh];
    this.near = near;
    this.far = far;
    this.ground = instanced(
      new THREE.BufferAttribute(
        new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
        3,
      ),
      [0, 1, 2, 0, 2, 3],
      GROUND_BUFFERS,
      GROUND_MOST,
      groundMaterial(this.uniforms),
    );
    this.object.add(near, far, this.ground);
  }

  setSun(x: number, y: number, z: number): void {
    this.uniforms.vehSun.value.set(x, y, z);
    // LAMPS GO ON before the sun is quite down.
    this.uniforms.vehNight.value =
      1 - THREE.MathUtils.smoothstep(y, -0.06, 0.05);
  }

  setGain(gain: number): void {
    for (const mesh of [this.near, this.far]) {
      (mesh.material as THREE.MeshStandardMaterial).color.setScalar(gain);
    }
  }

  show(traffic: CityTraffic | undefined): void {
    if (traffic === this.traffic) return;
    this.traffic = traffic;
    this.flow = traffic && createTrafficFlow(traffic.network, traffic);
    this.lastMs = undefined;
    this.movingRgb.clear();
    const count = (traffic?.parked.length ?? 0) / PARKED_FIELDS;
    this.parkedRgb = new Float32Array(count * 6);
    for (let i = 0; i < count; i += 1) {
      const at = i * PARKED_FIELDS;
      this.parkedRgb.set(
        this.colours(traffic!.parked[at + 6]!, traffic!.parked[at + 7]!),
        i * 6,
      );
    }
    this.hide();
  }

  private hide(): void {
    for (const mesh of [this.near, this.far, this.ground]) mesh.visible = false;
    this.moves = false;
    this.drawn = { near: 0, far: 0, moving: 0, triangles: 0, draws: 0 };
  }

  /** Both colours of a vehicle as the shader wants them. */
  private colours(kind: number, seed: number): readonly number[] {
    const { area, livery } = this.traffic!;
    return vehicleColours(VEHICLE_KINDS[kind]!, seed, area, livery).flatMap(
      (rgb) => this.rgb.setRGB(...rgb, THREE.SRGBColorSpace).toArray(),
    );
  }

  follow({ camera, atMs, isStill, withRoads = true }: TrafficFrame): void {
    const { traffic, flow } = this;
    if (traffic === undefined || flow === undefined || !withRoads) {
      if (this.drawn.draws > 0) this.hide();
      return;
    }
    this.object.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    this.object.worldToLocal(camera.getWorldPosition(this.eye));
    const seconds =
      this.lastMs === undefined || isStill === true
        ? 0
        : Math.max(0, atMs - this.lastMs) / 1000;
    this.lastMs = atMs;
    const night = this.uniforms.vehNight.value;
    flow.step(seconds, this.eye, 1 - (1 - NIGHT_SHARE) * night);
    this.matrix
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(this.object.matrixWorld);
    this.frustum.setFromProjectionMatrix(
      this.matrix,
      camera.coordinateSystem,
      camera.reversedDepth,
    );
    const inPicture = [
      ...this.seen(traffic.parked, PARKED_FIELDS, traffic.parked.length, false),
      ...this.seen(
        flow.vehicles,
        MOVING_FIELDS,
        flow.count * MOVING_FIELDS,
        true,
      ),
    ].sort((a, b) => a.awayM - b.awayM);
    this.fill(inPicture);
    this.moves = isStill !== true && inPicture.some(({ isMoving }) => isMoving);
  }

  /** The vehicles of a buffer that are close enough and in the picture. */
  private seen(
    from: Float32Array,
    fields: number,
    length: number,
    isMoving: boolean,
  ): Candidate[] {
    const out: Candidate[] = [];
    const { center } = this.sphere;
    for (let at = 0; at < length; at += fields) {
      center.set(from[at]!, from[at + 1]! + 1, from[at + 2]);
      const awayM = center.distanceTo(this.eye);
      if (awayM > FAR_M) continue;
      this.sphere.radius = 7;
      if (this.frustum.intersectsSphere(this.sphere)) {
        out.push({ isMoving, at, awayM });
      }
    }
    return out;
  }

  private fill(all: readonly Candidate[]): void {
    const nearEnd = all.findIndex(({ awayM }) => awayM > NEAR_M);
    const near = Math.min(NEAR_MOST, nearEnd === -1 ? all.length : nearEnd);
    const shown = Math.min(all.length, near + FAR_MOST);
    // A CROWD is seen less far: the last ones dissolve, none drops out.
    const reachM = shown < all.length ? all[shown]!.awayM : FAR_M;
    let [onGround, triangles, moving] = [0, 0, 0];
    all.slice(0, shown).forEach((candidate, i) => {
      const isNear = i < near;
      const look = this.lookOf(candidate, reachM);
      put(
        isNear ? this.near : this.far,
        isNear ? i : i - near,
        modelValues(look),
      );
      triangles += this.triangles[isNear ? 0 : 1]![look.kind]!;
      if (look.isMoving) moving += 1;
      if (look.awayM > GROUND_M || onGround >= GROUND_MOST) return;
      put(this.ground, onGround, groundValues(look));
      onGround += 1;
    });
    const draws = [
      [this.near, near],
      [this.far, shown - near],
      [this.ground, onGround],
    ] as const;
    for (const [mesh, count] of draws) upload(mesh, count);
    this.drawn = {
      near,
      far: shown - near,
      moving,
      triangles: triangles + onGround * 2,
      draws: draws.filter(([, count]) => count > 0).length,
    };
  }

  /** Reads a vehicle from its buffer. */
  private lookOf({ isMoving, at, awayM }: Candidate, reachM: number): Look {
    const from = isMoving ? this.flow!.vehicles : this.traffic!.parked;
    const [kind, seed] = [from[at + 6]!, from[at + 7]!];
    const first = (at / PARKED_FIELDS) * 6;
    const fade = THREE.MathUtils.smoothstep(awayM, reachM * FADE_FROM, reachM);
    return {
      isMoving,
      awayM,
      kind,
      seed,
      isRider: VEHICLE_KINDS[kind] === "bicycle",
      place: [from[at]!, from[at + 1]!, from[at + 2]!, from[at + 3]!],
      slopes: [from[at + 4]!, from[at + 5]!],
      rgb: isMoving
        ? this.rgbOfMoving(kind, seed)
        : this.parkedRgb.subarray(first, first + 6),
      shown: (isMoving ? from[at + 8]! : 1) * (1 - fade),
      isBraking: isMoving && from[at + 9]! > 0.5,
      goneM: isMoving ? from[at + 10]! : 0,
    };
  }

  private rgbOfMoving(kind: number, seed: number): readonly number[] {
    const key = kind + seed;
    let rgb = this.movingRgb.get(key);
    if (rgb === undefined) {
      if (this.movingRgb.size > 2000) this.movingRgb.clear();
      rgb = this.colours(kind, seed);
      this.movingRgb.set(key, rgb);
    }
    return rgb;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const mesh of [this.near, this.far, this.ground]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const texture of this.textures) texture.dispose();
    this.traffic = undefined;
    this.flow = undefined;
  }
}

/** How far the pedals turn with each metre, radians. */
const PEDAL_PER_M = 1.25;

/** A vehicle of this frame as it is drawn. */
interface Look {
  readonly isMoving: boolean;
  readonly awayM: number;
  readonly kind: number;
  readonly seed: number;
  readonly isRider: boolean;
  readonly place: readonly number[];
  /** Ahead and to the right. */
  readonly slopes: readonly [number, number];
  readonly rgb: ArrayLike<number>;
  /** How much of it is there, 0 to 1. */
  readonly shown: number;
  readonly isBraking: boolean;
  readonly goneM: number;
}

type Values = Readonly<Record<string, readonly number[]>>;

/** What its lamps do: a PARKED CAR has them off. */
function lampsOf({ isMoving, isBraking, isRider }: Look): number {
  if (!isMoving) return 0;
  return isBraking && !isRider ? 1 : 0.5;
}

function modelValues(look: Look): Values {
  const { place, slopes, kind, shown, rgb, isRider, goneM, seed } = look;
  return {
    vehPlace: place,
    vehTilt: [...slopes, kind, shown],
    vehFirst: [rgb[0]!, rgb[1]!, rgb[2]!, lampsOf(look)],
    vehSecond: [
      rgb[3]!,
      rgb[4]!,
      rgb[5]!,
      isRider ? goneM * PEDAL_PER_M : seed,
    ],
  };
}

function groundValues(look: Look): Values {
  const { place, slopes, kind, shown, isRider, isMoving, awayM } = look;
  const [lengthM, widthM, heightM] = VEHICLE_SIZE_M[VEHICLE_KINDS[kind]!];
  const fade = THREE.MathUtils.smoothstep(awayM, GROUND_M * 0.8, GROUND_M);
  const beam = isRider ? 0.25 : 1;
  return {
    vehPlace: place,
    vehTilt: [...slopes, 0, shown * (1 - fade)],
    vehSize: [
      isRider ? 0.16 : widthM / 2,
      lengthM / 2,
      heightM * 0.8,
      isMoving ? beam : 0,
    ],
  };
}

/** Writes the values of one instance. */
function put(mesh: Mesh, item: number, values: Values): void {
  for (const [name, four] of Object.entries(values)) {
    (mesh.geometry.getAttribute(name).array as Float32Array).set(
      four,
      item * 4,
    );
  }
}

/** Shows the first `count` instances and hands them to the GPU. */
function upload(mesh: Mesh, count: number): void {
  mesh.visible = count > 0;
  mesh.geometry.instanceCount = count;
  if (count === 0) return;
  for (const attribute of Object.values(mesh.geometry.attributes)) {
    if (attribute instanceof THREE.InstancedBufferAttribute) {
      uploadPrefix(attribute, count);
    }
  }
}

export function createTrafficLayer(): TrafficLayer {
  return new Layer();
}
