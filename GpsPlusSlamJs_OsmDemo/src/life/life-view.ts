/**
 * What moves in the city, as the 3D view holds it: takes the lines and places
 * of `buildCityLife`, puts a model on those near the camera and moves them.
 *
 * A TRIAL, off without `?try=`: `birds`, `boats`, `trains`, `cars`, `parked`,
 * `people`, `bikes`, `animals`, `flags`, `wind`, or `life` for all of them.
 *
 * ONE PLACE FOR EVERYTHING AT A TIME: where a thing is follows from the clock
 * alone, so two pages at the same second show the same, and nothing drifts.
 *
 * @see life-view.ts.md
 */

import {
  LIFE_ROUTE_FIELDS,
  LIFE_SPOT_FIELDS,
  lifeRandom,
  type CityLife,
  type LifeRoute,
} from "osm-h3";
import * as THREE from "three";

import type { PartShift } from "../held-city.js";
import {
  flagRow,
  flagTexture,
  lifeGeometry,
  type LifeModel,
} from "./life-models.js";
import {
  beamMaterial,
  lifeMaterial,
  shadowMaterial,
  type LifeUniforms,
} from "./life-shader.js";

export const LIFE_KINDS = [
  "birds",
  "boats",
  "trains",
  "cars",
  "parked",
  "people",
  "bikes",
  "animals",
  "flags",
  "wind",
] as const;
export type LifeKind = (typeof LIFE_KINDS)[number];

/** The kinds a link asks for with `try=`; empty without it. */
export function lifeKindsAtBoot(search: string): ReadonlySet<LifeKind> {
  const asked = (new URLSearchParams(search).get("try") ?? "").split(",");
  return new Set(
    asked.includes("life")
      ? LIFE_KINDS
      : LIFE_KINDS.filter((kind) => asked.includes(kind)),
  );
}

/** How far each model is drawn, metres, and how many at most. */
const DRAWN: Readonly<
  Record<LifeModel, readonly [reachM: number, most: number]>
> = {
  hatchback: [650, 260],
  saloon: [650, 260],
  tall: [650, 200],
  van: [650, 120],
  bus: [900, 20],
  tramHead: [1300, 40],
  tramBody: [1300, 60],
  trainHead: [1500, 40],
  trainBody: [1500, 160],
  person: [240, 260],
  cyclist: [320, 60],
  bird: [600, 160],
  sittingBird: [110, 80],
  smallBoat: [600, 160],
  yacht: [800, 120],
  sailing: [1500, 40],
  longBoat: [900, 60],
  ferry: [1500, 24],
  cow: [600, 120],
  sheep: [450, 120],
  flag: [400, 90],
  turbine: [5000, 24],
};

/** The camera moves this far before what is near is chosen again, metres. */
const STEP_M = 12;
/** Instances hold these numbers: place, turn; shape; two colours; the clock. */
const TURN = { up: Math.PI } as const;

const CAR_COLOURS = [
  0xe9eae8, 0xf2f2ef, 0xc4c8ca, 0x8d9499, 0x55595e, 0x2a2c30, 0x24262a,
  0x1f3350, 0x2f4f7c, 0x7d1f22, 0xa92c2a, 0x3f5145, 0x8a8069, 0xb9b2a2,
] as const;
const SHIRTS = [
  0x2f4260, 0x3a3d42, 0x8a2f2f, 0xd9d4c8, 0x4f6b52, 0xb7793a, 0x6b7f93,
  0x23262b, 0xc7b28f, 0x7a4a5c, 0xe6e4df, 0x3f7389,
] as const;
const TROUSERS = [
  0x27303f, 0x33363b, 0x4c5a6e, 0x6e6250, 0x1f2125, 0xa39880,
] as const;
const HULLS = [
  0xf1efe9, 0xf1efe9, 0xe4ded0, 0x2d4a63, 0x7a3b2e, 0x3c5a4a, 0xb59a6a,
] as const;
const TRIMS = [0x28527a, 0x9c2f2a, 0x2f5d4b, 0x3b3f44, 0xc58b2c] as const;
/** Trams and trains: the body and the band round the windows. */
const LIVERIES = [
  [0xc22f2c, 0xf1eee6],
  [0xf0eee8, 0xc22f2c],
  [0x2a5c8f, 0xeef0f0],
  [0xe8b52b, 0xf4f1e8],
  [0x3f7a55, 0xf1eee2],
  [0xd9dbdc, 0x33475c],
] as const;

const pick = <T>(list: readonly T[], seed: number): T =>
  list[Math.floor(lifeRandom(seed) * list.length)]!;

interface Look {
  readonly first: number;
  readonly second: number;
}

/** Whether the last thing found room in its swarm: else it has no shadow. */
let hasRoom = true;

/** The instances of one model, written anew for every frame. */
class Swarm {
  readonly mesh: THREE.Mesh;
  private readonly place: Float32Array;
  private readonly shape: Float32Array;
  private readonly first: Uint8Array;
  private readonly second: Uint8Array;
  private readonly attributes: THREE.InstancedBufferAttribute[];
  count = 0;
  readonly triangles: number;

  constructor(
    model: LifeModel,
    material: THREE.Material,
    readonly reachM: number,
    readonly most: number,
  ) {
    const geometry = lifeGeometry(model);
    this.triangles = geometry.getAttribute("position").count / 3;
    this.place = new Float32Array(most * 4);
    this.shape = new Float32Array(most * 4);
    this.first = new Uint8Array(most * 4);
    this.second = new Uint8Array(most * 4);
    const add = (
      name: string,
      array: Float32Array | Uint8Array,
      size: number,
      normalized = false,
    ) => {
      const attribute = new THREE.InstancedBufferAttribute(
        array,
        size,
        normalized,
      );
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    };
    this.attributes = [
      add("iPlace", this.place, 4),
      add("iShape", this.shape, 4),
      add("iFirst", this.first, 4, true),
      add("iSecond", this.second, 4, true),
    ];
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = `life-${model}`;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.raycast = () => undefined;
    this.mesh.userData["cosmetic"] = true;
    this.mesh.visible = false;
  }

  /**
   * `pitch`: nose up, radians. `phase`: the clock of its limbs or wings, `beat`
   * how strongly they move. `seen`: 0 gone to 1 there.
   */
  add(
    x: number,
    y: number,
    z: number,
    heading: number,
    look: Look,
    seed: number,
    of: {
      readonly pitch?: number;
      readonly roll?: number;
      readonly scale?: number;
      readonly phase?: number;
      readonly beat?: number;
      readonly seen?: number;
    } = {},
  ): void {
    hasRoom = this.count < this.most;
    if (!hasRoom) return;
    const at = this.count * 4;
    this.place.set([x, y, z, heading], at);
    this.shape.set(
      [
        of.pitch ?? 0,
        of.scale ?? 1,
        (of.phase ?? 0) % 6283.185307,
        of.roll ?? 0,
      ],
      at,
    );
    this.first.set(
      [
        look.first >> 16,
        (look.first >> 8) & 255,
        look.first & 255,
        Math.round((of.seen ?? 1) * 255),
      ],
      at,
    );
    this.second.set(
      [
        look.second >> 16,
        (look.second >> 8) & 255,
        look.second & 255,
        Math.round(
          (lifeRandom(seed + 77) * 0.5 +
            0.5 * 0 +
            (of.beat === undefined || of.beat > 0.5 ? 0.5 : 0)) *
            255,
        ),
      ],
      at,
    );
    this.count += 1;
  }

  flush(): void {
    const geometry = this.mesh.geometry as THREE.InstancedBufferGeometry;
    geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    for (const attribute of this.attributes) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}

/** Soft dark ground under and beside what stands in the sun. */
class Shadows {
  readonly mesh: THREE.Mesh;
  private static readonly MOST = 1100;
  private readonly place = new Float32Array(Shadows.MOST * 4);
  private readonly size = new Float32Array(Shadows.MOST * 4);
  private readonly attributes: THREE.InstancedBufferAttribute[];
  count = 0;

  constructor(material: THREE.Material) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.attributes = [
      new THREE.InstancedBufferAttribute(this.place, 4),
      new THREE.InstancedBufferAttribute(this.size, 4),
    ];
    this.attributes.forEach((attribute, i) => {
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(i === 0 ? "iPlace" : "iSize", attribute);
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "life-shadows";
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => undefined;
    this.mesh.userData["cosmetic"] = true;
    this.mesh.visible = false;
  }

  /** Under a thing of `half` width and length and `height`. */
  add(
    x: number,
    y: number,
    z: number,
    heading: number,
    halfW: number,
    halfL: number,
    height: number,
    seen: number,
    pitch = 0,
  ): void {
    if (!hasRoom || this.count >= Shadows.MOST || seen <= 0.02) return;
    this.place.set([x, y, z, heading], this.count * 4);
    this.size.set(
      [halfW, halfL, height, Math.min(0.999, seen) + Math.round(pitch * 200)],
      this.count * 4,
    );
    this.count += 1;
  }

  flush(): void {
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount =
      this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    for (const attribute of this.attributes) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}

/** A route with its lengths, and what its things need to find their place. */
interface Track {
  readonly route: LifeRoute;
  readonly at: Float32Array;
  readonly length: number;
  readonly middle: THREE.Vector3;
  readonly radius: number;
  /** For things that stop: when each stretch begins, and how long it is. */
  readonly plan?: readonly {
    readonly from: number;
    readonly to: number;
    readonly starts: number;
    readonly takes: number;
  }[];
  readonly round: number;
}

const DWELL_S = 14;
const ACCEL = 0.9;

function trackOf(route: LifeRoute): Track {
  const { points } = route;
  const n = points.length / LIFE_ROUTE_FIELDS;
  const at = new Float32Array(n);
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i += 1) {
    const o = i * LIFE_ROUTE_FIELDS;
    box.expandByPoint(p.set(points[o]!, points[o + 1]!, points[o + 2]!));
    if (i > 0)
      at[i] =
        at[i - 1]! +
        Math.hypot(
          points[o]! - points[o - 5]!,
          points[o + 2]! - points[o - 3]!,
        );
  }
  const length = at[n - 1]!;
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  if (route.stops.length === 0) {
    return {
      route,
      at,
      length,
      middle: sphere.center,
      radius: sphere.radius,
      round: length / Math.max(0.1, route.speed),
    };
  }
  const marks = [
    0,
    ...route.stops.filter((s) => s > 30 && s < length - 5),
    length,
  ];
  let clock = 0;
  const plan = marks.slice(1).map((to, i) => {
    const from = marks[i]!;
    const takes = (to - from) / route.speed + route.speed / ACCEL;
    const starts = clock;
    clock += takes + (i < marks.length - 2 ? DWELL_S : 0);
    return { from, to, starts, takes };
  });
  return {
    route,
    at,
    length,
    middle: sphere.center,
    radius: sphere.radius,
    plan,
    round: clock,
  };
}

/** How far along something is that left `t` seconds ago. */
function placeAfter({ plan, route, length }: Track, t: number): number {
  if (plan === undefined) return Math.min(length, t * route.speed);
  for (let i = plan.length - 1; i >= 0; i -= 1) {
    const { from, to, starts, takes } = plan[i]!;
    if (t < starts) continue;
    const s = Math.min(t - starts, takes);
    const way = to - from;
    const ramp = Math.min(route.speed / ACCEL, takes / 2);
    const v = way / (takes - ramp);
    if (s < ramp) return from + (v * s * s) / (2 * ramp);
    if (s > takes - ramp) return to - (v * (takes - s) ** 2) / (2 * ramp);
    return from + v * (s - ramp / 2);
  }
  return 0;
}

interface Pose {
  x: number;
  y: number;
  z: number;
  heading: number;
  side: number;
  lanes: number;
}

/** The place `s` metres along; past an end it goes straight on. */
function onTrack({ at, route: { points } }: Track, s: number, out: Pose): Pose {
  let low = 0;
  let high = at.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (at[mid]! <= s) low = mid;
    else high = mid;
  }
  const a = low * LIFE_ROUTE_FIELDS;
  const b = high * LIFE_ROUTE_FIELDS;
  const t = (s - at[low]!) / (at[high]! - at[low]! || 1);
  const mix = (k: number): number =>
    points[a + k]! + (points[b + k]! - points[a + k]!) * t;
  out.x = mix(0);
  out.y = mix(1);
  out.z = mix(2);
  out.heading = Math.atan2(
    points[b]! - points[a]!,
    -(points[b + 2]! - points[a + 2]!),
  );
  const inside = Math.min(1, Math.max(0, t));
  out.side = points[a + 3]! + (points[b + 3]! - points[a + 3]!) * inside;
  out.lanes = points[a + 4]!;
  return out;
}

const pose = (): Pose => ({ x: 0, y: 0, z: 0, heading: 0, side: 0, lanes: 1 });

export interface LifeStats {
  readonly draws: number;
  readonly triangles: number;
  readonly things: number;
  readonly cpuMs: number;
}

export class LifeView {
  readonly object = new THREE.Group();
  private readonly uniforms: LifeUniforms = {
    uLifeTime: { value: 0 },
    uLifeNight: { value: 0 },
    uLifeSun: { value: new THREE.Vector3(0.4, 0.8, 0.4) },
    uLifeFlags: { value: flagTexture() },
  };
  private readonly material = lifeMaterial(this.uniforms);
  private readonly dark = shadowMaterial(this.uniforms);
  private readonly shadows = new Shadows(this.dark);
  /** The light in front of cars at night. */
  private readonly glow = beamMaterial(this.uniforms);
  private readonly beams = new Shadows(this.glow);
  private readonly swarms = new Map<LifeModel, Swarm>();
  private built: CityLife | undefined;
  private tracks: readonly Track[] = [];
  private near: readonly Track[] = [];
  private spots: Record<string, readonly number[]> = {};
  private chosenAt: THREE.Vector3 | undefined;
  private readonly eye = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private lastMs: number | undefined;
  private time = 1000;
  private moves = false;
  private cpuMs = 0;

  constructor(
    parent: THREE.Object3D,
    private readonly kinds: ReadonlySet<LifeKind>,
  ) {
    this.object.name = "life";
    this.object.add(this.shadows.mesh, this.beams.mesh);
    parent.add(this.object);
  }

  setGain(gain: number): void {
    this.material.color.setScalar(gain);
  }

  /** The unit vector to the sun; under the horizon the lamps come on. */
  setSun({
    x,
    y,
    z,
  }: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  }): void {
    this.uniforms.uLifeSun.value.set(x, y, z);
    this.uniforms.uLifeNight.value = THREE.MathUtils.smoothstep(
      -y,
      -0.08,
      0.06,
    );
  }

  show(built: CityLife | undefined, shift: PartShift | undefined): void {
    if (built !== this.built) {
      this.built = built;
      this.tracks = (built?.routes ?? [])
        .filter(({ kind }) => this.wants(kind))
        .map(trackOf);
      this.chosenAt = undefined;
      for (const { mesh } of this.swarms.values()) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      }
      this.swarms.clear();
    }
    if (shift !== undefined)
      this.object.position.set(shift.x, shift.up, -shift.y);
  }

  private wants(kind: LifeRoute["kind"]): boolean {
    const by = {
      car: "cars",
      tram: "trains",
      train: "trains",
      walk: "people",
      bike: "bikes",
      ferry: "boats",
      ship: "boats",
    } as const;
    return this.kinds.has(by[kind]);
  }

  private swarm(model: LifeModel): Swarm {
    let swarm = this.swarms.get(model);
    if (swarm === undefined) {
      const [reachM, most] = DRAWN[model];
      swarm = new Swarm(model, this.material, reachM, most);
      this.swarms.set(model, swarm);
      this.object.add(swarm.mesh);
    }
    return swarm;
  }

  /** Whether something of radius `r` is in the picture and near enough. */
  private sees(
    x: number,
    y: number,
    z: number,
    r: number,
    reachM: number,
  ): boolean {
    this.ball.center.set(x, y, z);
    this.ball.radius = r;
    return (
      this.eye.distanceTo(this.ball.center) < reachM &&
      this.frustum.intersectsSphere(this.ball)
    );
  }

  /** 1 near by, down to 0 over the last fifth of how far it is drawn. */
  private fade(x: number, y: number, z: number, reachM: number): number {
    const away =
      Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) / reachM;
    return Math.min(1, Math.max(0, (1 - away) * 5));
  }

  /** Once per frame, before it is drawn; `atMs` on the frames' clock. */
  follow(
    camera: THREE.PerspectiveCamera,
    atMs: number,
    isWanted: boolean,
  ): void {
    const started = performance.now();
    const step = Math.min(
      0.1,
      Math.max(0, (atMs - (this.lastMs ?? atMs)) / 1000),
    );
    this.lastMs = atMs;
    this.time += step;
    // A picture of a given second, for tests and screenshots.
    const fixed = (globalThis as { __lifeTime?: number }).__lifeTime;
    if (fixed !== undefined) this.time = 1000 + fixed;
    this.uniforms.uLifeTime.value = this.time;
    this.object.visible = isWanted && this.built !== undefined;
    this.moves = false;
    if (!this.object.visible) return;
    this.object.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    camera.getWorldPosition(this.eye);
    this.object.worldToLocal(this.eye);
    this.matrix
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(this.object.matrixWorld);
    this.frustum.setFromProjectionMatrix(this.matrix);
    if (
      this.chosenAt === undefined ||
      this.chosenAt.distanceTo(this.eye) > STEP_M
    )
      this.choose();
    for (const swarm of this.swarms.values()) swarm.count = 0;
    this.shadows.count = 0;
    this.beams.count = 0;
    this.moveRoutes();
    this.placeSpots();
    for (const swarm of this.swarms.values()) swarm.flush();
    this.shadows.flush();
    this.beams.flush();
    this.cpuMs = performance.now() - started;
    (globalThis as { __lifeStats?: LifeStats }).__lifeStats = this.stats;
  }

  get stats(): LifeStats {
    const shown = [...this.swarms.values()].filter(({ count }) => count > 0);
    return {
      draws: shown.length + (this.shadows.count > 0 ? 1 : 0),
      triangles:
        shown.reduce((sum, s) => sum + s.count * s.triangles, 0) +
        this.shadows.count * 2,
      things: shown.reduce((sum, { count }) => sum + count, 0),
      cpuMs: Math.round(this.cpuMs * 10) / 10,
    };
  }

  wantsFrame(): boolean {
    return this.object.visible && this.moves;
  }

  /** What is near enough to be looked at in every frame. */
  private choose(): void {
    const built = this.built!;
    this.chosenAt = this.eye.clone();
    const reach = {
      car: 650,
      tram: 1300,
      train: 1500,
      walk: 240,
      bike: 320,
      ferry: 1500,
      ship: 900,
    } as const;
    this.near = this.tracks.filter(
      ({ middle, radius, route }) =>
        middle.distanceTo(this.eye) - radius < reach[route.kind] + STEP_M,
    );
    const { kinds } = this;
    const close = (
      spots: Float32Array,
      reachM: number,
      isOn: boolean,
    ): number[] => {
      const found: (readonly [number, number])[] = [];
      if (!isOn) return [];
      for (let o = 0; o < spots.length; o += LIFE_SPOT_FIELDS) {
        const away = Math.hypot(
          spots[o]! - this.eye.x,
          spots[o + 1]! - this.eye.y,
          spots[o + 2]! - this.eye.z,
        );
        if (away < reachM + STEP_M) found.push([away, o]);
      }
      // The nearest first: they are what is left when a swarm is full.
      return found.sort((a, b) => a[0] - b[0]).map(([, o]) => o);
    };
    this.spots = {
      parked: close(built.parked, 650, kinds.has("parked")),
      moored: close(built.moored, 800, kinds.has("boats")),
      sailing: close(built.sailing, 1500, kinds.has("boats")),
      standing: close(built.standing, 240, kinds.has("people")),
      flocks: close(built.flocks, 600, kinds.has("birds")),
      groundBirds: close(built.groundBirds, 110, kinds.has("birds")),
      grazing: close(built.grazing, 600, kinds.has("animals")),
      flags: close(built.flags, 400, kinds.has("flags")),
      turbines: close(built.turbines, 5000, kinds.has("wind")),
    };
  }

  /** Fewer are out at night. */
  private get awake(): number {
    return 1 - 0.7 * this.uniforms.uLifeNight.value;
  }

  private moveRoutes(): void {
    const p = pose();
    const front = pose();
    const back = pose();
    const T = this.time;
    for (const track of this.near) {
      const { route, length } = track;
      const { kind, seed, perKm } = route;
      if (kind === "tram" || kind === "train") {
        this.moveTrain(track, front, back);
        continue;
      }
      const isWater = kind === "ferry" || kind === "ship";
      const share =
        kind === "walk" || kind === "bike"
          ? this.awake
          : isWater
            ? 1
            : 0.35 + 0.65 * this.awake;
      const wanted = (perKm * length * share) / 1000;
      const count =
        Math.floor(wanted) + (lifeRandom(seed) < wanted % 1 ? 1 : 0);
      for (const lane of route.bothWays ? [1, -1] : [1]) {
        for (let i = 0; i < count; i += 1) {
          const own = seed * 13 + i * 101 + (lane > 0 ? 0 : 7);
          const slot = (i + 0.5 + (lifeRandom(own) - 0.5) * 0.72) / count;
          // PEOPLE WALK AT THEIR OWN PACE; on a lane nobody overtakes.
          const pace = kind === "walk" ? 0.8 + 0.45 * lifeRandom(own + 1) : 1;
          // WHO CAN TURN ROUND does so at the end of the way; cars and bikes
          // on a lane go on and are gone.
          const turns = kind === "walk" || kind === "ferry";
          const round = turns ? 2 * length : length;
          const gone =
            ((slot + (turns && lane < 0 ? 1 : 0)) * length +
              T * route.speed * pace) %
            round;
          const way = turns ? (gone < length ? 1 : -1) : lane;
          const s = turns
            ? gone < length
              ? gone
              : round - gone
            : way > 0
              ? gone
              : length - gone;
          onTrack(track, s, p);
          const [halfL, reachM] =
            kind === "car"
              ? [1.3, 650]
              : kind === "walk"
                ? [0.1, 240]
                : kind === "bike"
                  ? [0.5, 320]
                  : kind === "ferry"
                    ? [9, 1500]
                    : [5, 900];
          if (!this.sees(p.x, p.y, p.z, halfL * 3 + 9, reachM)) continue;
          const isBus =
            kind === "car" && lifeRandom(own + 9) < 0.03 && route.perKm > 7;
          const half = isBus ? 4 : halfL;
          onTrack(track, s + way * half, front);
          onTrack(track, s - way * half, back);
          const heading = Math.atan2(front.x - back.x, -(front.z - back.z));
          const pitch = Math.atan2(front.y - back.y, 2 * half);
          let side = p.side;
          if (kind === "walk")
            side = (lifeRandom(own + 2) * 1.6 - 0.8) * p.side;
          else if (kind === "car") {
            // A ONE-WAY STREET has all its lanes around the line.
            const lane = Math.floor(lifeRandom(own + 3) * p.lanes);
            const from =
              p.side === 0
                ? (lane - (p.lanes - 1) / 2) * 3
                : p.lanes > 1
                  ? (lane + 0.5) * 3
                  : p.side;
            side = this.built!.leftHand && p.side !== 0 ? -from : from;
          } else if (this.built!.leftHand && !isWater) side = -side;
          const x = (front.x + back.x) / 2 + Math.cos(heading) * side;
          const z = (front.z + back.z) / 2 + Math.sin(heading) * side;
          const y = (front.y + back.y) / 2;
          const ends = Math.min(1, turns ? 1 : Math.min(s, length - s) / 14);
          const seen = this.fade(x, y, z, reachM) * ends;
          if (seen <= 0) continue;
          this.moves = true;
          this.putMoving(
            kind,
            own,
            isBus,
            { x, y, z, heading, pitch, seen },
            gone * pace,
          );
        }
      }
    }
  }

  private putMoving(
    kind: "car" | "walk" | "bike" | "ferry" | "ship",
    own: number,
    isBus: boolean,
    {
      x,
      y,
      z,
      heading,
      pitch,
      seen,
    }: {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly heading: number;
      readonly pitch: number;
      readonly seen: number;
    },
    gone: number,
  ): void {
    if (kind === "car") {
      if (isBus) {
        const [first, second] = pick(LIVERIES, own);
        this.swarm("bus").add(x, y, z, heading, { first, second }, own, {
          pitch,
          seen,
        });
        this.shadows.add(x, y, z, heading, 1.25, 5.8, 2.9, seen, pitch);
      } else this.putCar(x, y, z, heading, pitch, own, seen);
      if (this.uniforms.uLifeNight.value > 0.02) {
        this.beams.add(x, y, z, heading, 1, 2.1, 0, seen, pitch);
      }
      return;
    }
    if (kind === "walk" || kind === "bike") {
      const look = {
        first: pick(SHIRTS, own + 4),
        second: pick(TROUSERS, own + 5),
      };
      const scale = 0.93 + 0.13 * lifeRandom(own + 6);
      const phase = gone * (kind === "walk" ? 4.6 : 3) + own;
      this.swarm(kind === "walk" ? "person" : "cyclist").add(
        x,
        y,
        z,
        heading,
        look,
        own,
        { scale, phase, seen, pitch: kind === "bike" ? pitch : 0 },
      );
      this.shadows.add(
        x,
        y,
        z,
        heading,
        kind === "walk" ? 0.2 : 0.18,
        kind === "walk" ? 0.17 : 0.7,
        1.6,
        seen,
      );
      return;
    }
    const bob = Math.sin(this.time * 0.9 + own) * 0.05;
    const look = { first: pick(HULLS, own), second: pick(TRIMS, own + 1) };
    if (kind === "ferry") {
      this.swarm("ferry").add(x, y + 0.1 + bob, z, heading, look, own, {
        seen,
        pitch: bob * 0.1,
        scale: 0.9,
      });
      this.shadows.add(x, y + 0.05, z, heading, 3.4, 12, 6, seen);
    } else {
      this.swarm("longBoat").add(x, y + 0.1 + bob, z, heading, look, own, {
        seen,
        pitch: 0.01 + bob * 0.1,
        scale: 1.15,
      });
      this.shadows.add(x, y + 0.05, z, heading, 1.7, 7.6, 1.9, seen);
    }
  }

  private putCar(
    x: number,
    y: number,
    z: number,
    heading: number,
    pitch: number,
    own: number,
    seen: number,
  ): void {
    const kind = lifeRandom(own + 21);
    const model =
      kind < 0.42
        ? "hatchback"
        : kind < 0.66
          ? "tall"
          : kind < 0.9
            ? "saloon"
            : "van";
    const first =
      model === "van" && lifeRandom(own + 22) < 0.65
        ? 0xeeeeea
        : pick(CAR_COLOURS, own + 23);
    this.swarm(model).add(x, y, z, heading, { first, second: first }, own, {
      pitch,
      seen,
      scale: 0.96 + 0.09 * lifeRandom(own + 24),
    });
    this.shadows.add(
      x,
      y,
      z,
      heading,
      model === "van" ? 0.95 : 0.84,
      model === "van" ? 2.55 : 2.08,
      model === "van" ? 1.9 : 1.25,
      seen,
      pitch,
    );
  }

  private moveTrain(track: Track, front: Pose, back: Pose): void {
    const { route, length } = track;
    const { seed } = route;
    const isTram = route.kind === "tram";
    const stands = route.speed === 0;
    const wanted = (Math.abs(route.perKm) * length) / 1000;
    const count = stands
      ? 1
      : Math.max(
          length > 350 ? 1 : 0,
          Math.floor(wanted) + (lifeRandom(seed) < wanted % 1 ? 1 : 0),
        );
    const [long, gap, half] = isTram ? [7.9, 7.9, 2.6] : [23, 23.7, 8.2];
    const [first, second] =
      LIVERIES[
        Math.floor(
          lifeRandom(isTram ? 5 : Math.floor(seed / 7)) * LIVERIES.length,
        )
      ]!;
    for (let i = 0; i < count; i += 1) {
      const parts = isTram
        ? 3 + (seed % 3)
        : stands
          ? Math.max(3, Math.min(7, Math.floor((length - 30) / gap)))
          : 4 + (seed % 5);
      const run = track.round + (parts * gap) / Math.max(1, route.speed);
      const t = stands
        ? 0
        : (this.time + ((i + lifeRandom(seed + i) * 0.5) / count) * run) % run;
      const head = stands
        ? length / 2 + (parts * gap) / 2
        : t > track.round
          ? length + (t - track.round) * route.speed
          : placeAfter(track, t);
      for (let k = 0; k < parts; k += 1) {
        const s = head - k * gap - long / 2;
        if (s < -4 || s > length + 4) continue;
        onTrack(track, s + half, front);
        onTrack(track, s - half, back);
        const x = (front.x + back.x) / 2;
        const y = (front.y + back.y) / 2;
        const z = (front.z + back.z) / 2;
        const reachM = isTram ? 1300 : 1500;
        if (!this.sees(x, y, z, long, reachM)) continue;
        const seen =
          this.fade(x, y, z, reachM) *
          Math.min(1, Math.max(0, Math.min(s, length - s) / 14 + 0.25));
        if (seen <= 0) continue;
        if (!stands) this.moves = true;
        const isLast = k === parts - 1;
        const heading =
          Math.atan2(front.x - back.x, -(front.z - back.z)) +
          (isLast ? TURN.up : 0);
        const pitch =
          Math.atan2(front.y - back.y, 2 * half) * (isLast ? -1 : 1);
        const isEnd = k === 0 || isLast;
        const model = isTram
          ? isEnd
            ? "tramHead"
            : "tramBody"
          : isEnd
            ? "trainHead"
            : "trainBody";
        this.swarm(model).add(x, y, z, heading, { first, second }, seed + k, {
          pitch,
          seen,
        });
        this.shadows.add(
          x,
          y,
          z,
          heading,
          isTram ? 1.2 : 1.45,
          long / 2,
          isTram ? 3.2 : 3.9,
          seen,
          pitch,
        );
      }
    }
  }

  private placeSpots(): void {
    const built = this.built!;
    const T = this.time;
    const each = (
      name: string,
      from: Float32Array,
      reachM: number,
      r: number,
      put: (
        x: number,
        y: number,
        z: number,
        heading: number,
        kind: number,
        seed: number,
        seen: number,
      ) => void,
    ): void => {
      for (const o of this.spots[name] ?? []) {
        const [x, y, z, heading, kind, seed] = from.subarray(
          o,
          o + 6,
        ) as unknown as [number, number, number, number, number, number];
        if (!this.sees(x, y, z, r, reachM)) continue;
        const seen = this.fade(x, y, z, reachM);
        if (seen > 0) put(x, y, z, heading, kind, seed, seen);
      }
    };
    each(
      "parked",
      built.parked,
      650,
      3,
      (x, y, z, heading, _kind, seed, seen) =>
        this.putCar(x, y, z, heading, 0, seed, seen),
    );
    each(
      "moored",
      built.moored,
      800,
      12,
      (x, y, z, heading, kind, seed, seen) => {
        const model =
          kind === 1 ? "yacht" : kind === 2 ? "longBoat" : "smallBoat";
        const { reachM } = this.swarm(model);
        const there = this.fade(x, y, z, reachM);
        if (there <= 0) return;
        const look = {
          first: pick(HULLS, seed),
          second: pick(TRIMS, seed + 1),
        };
        this.moves ||=
          seen > 0.9 && this.eye.distanceTo(this.ball.center) < 150;
        this.swarm(model).add(
          x,
          y + 0.08 + Math.sin(T * 1.1 + seed) * 0.03,
          z,
          heading + Math.sin(T * 0.4 + seed) * 0.02,
          look,
          seed,
          {
            seen: there,
            roll: Math.sin(T * 0.9 + seed) * (kind === 1 ? 0.025 : 0.035),
            scale: (kind === 1 ? 0.8 : 0.9) + 0.25 * lifeRandom(seed + 2),
          },
        );
        this.shadows.add(
          x,
          y + 0.05,
          z,
          heading,
          kind === 0 ? 0.85 : kind === 1 ? 1.1 : 1.5,
          kind === 0 ? 2.4 : kind === 1 ? 3.6 : 6.4,
          kind === 2 ? 1.8 : 0.6,
          there,
        );
      },
    );
    each("sailing", built.sailing, 1500, 95, (x, y, z, radius, _kind, seed) => {
      const turn = (T * 2.1) / radius + seed;
      const px = x + Math.sin(turn) * radius;
      const pz = z + Math.sin(turn * 2) * radius * 0.42;
      // The way it goes: along the figure of eight.
      const vx = Math.cos(turn);
      const vz = Math.cos(turn * 2) * 0.84;
      const seen = this.fade(px, y, pz, 1500);
      if (seen <= 0) return;
      this.moves = true;
      this.swarm("sailing").add(
        px,
        y + 0.1 + Math.sin(T + seed) * 0.06,
        pz,
        Math.atan2(vx, -vz),
        { first: pick(HULLS, seed), second: pick(TRIMS, seed + 1) },
        seed,
        { seen, roll: -0.14 - 0.03 * Math.sin(T * 0.7 + seed) },
      );
      this.shadows.add(
        px,
        y + 0.05,
        pz,
        Math.atan2(vx, -vz),
        1,
        3.6,
        1.6,
        seen,
      );
    });
    each(
      "standing",
      built.standing,
      240,
      1,
      (x, y, z, heading, _kind, seed, seen) => {
        if (lifeRandom(seed + 31) > this.awake) return;
        const sway = Math.sin(T * 0.5 + seed) * 0.12;
        this.swarm("person").add(
          x,
          y,
          z,
          heading + sway,
          { first: pick(SHIRTS, seed + 4), second: pick(TROUSERS, seed + 5) },
          seed,
          { seen, beat: 0, scale: 0.93 + 0.13 * lifeRandom(seed + 6) },
        );
        this.shadows.add(x, y, z, heading, 0.2, 0.17, 1.6, seen);
      },
    );
    each("flocks", built.flocks, 600, 80, (x, y, z, radius, kind, seed) =>
      this.putFlock(x, y, z, radius, kind, seed),
    );
    each(
      "groundBirds",
      built.groundBirds,
      110,
      1,
      (x, y, z, heading, kind, seed, seen) => {
        const ducks = kind === 1;
        const drift = ducks ? T * 0.12 + seed : 0;
        const px = x + Math.sin(drift) * 0.9;
        const pz = z + Math.cos(drift * 0.7) * 0.9;
        const drake = lifeRandom(seed + 1) < 0.5;
        const look = ducks
          ? {
              first: drake ? 0xb9b4a8 : 0x8a6d4e,
              second: drake ? 0x1f5a41 : 0x7a5f45,
            }
          : {
              first: pick([0x8e959c, 0x7b838b, 0xa9aeb2], seed),
              second: 0x566069,
            };
        this.moves = true;
        this.swarm("sittingBird").add(
          px,
          y + (ducks ? -0.05 : 0),
          pz,
          heading + Math.sin(T * 0.2 + seed) * 0.8,
          look,
          seed,
          {
            seen,
            beat: ducks ? 0 : 1,
            phase: T * 1.6 + seed * 1.7,
            scale: ducks ? 1.7 : 1.05,
          },
        );
        if (!ducks)
          this.shadows.add(px, y, pz, heading, 0.06, 0.14, 0.24, seen);
      },
    );
    each(
      "grazing",
      built.grazing,
      600,
      2,
      (x, y, z, heading, kind, seed, seen) => {
        const cows = kind !== 1;
        const breed = lifeRandom(
          Math.floor(x / 400) + Math.floor(z / 400) * 7 + 3,
        );
        const look = !cows
          ? { first: 0xe6e0d2, second: 0x3a3430 }
          : breed < 0.4
            ? {
                first: 0xf0ece4,
                second: lifeRandom(seed) < 0.7 ? 0x2a2624 : 0xf0ece4,
              }
            : breed < 0.75
              ? { first: 0x8a5230, second: 0x7a4628 }
              : { first: 0xf0ece4, second: 0x96572f };
        this.moves ||= this.eye.distanceTo(this.ball.center) < 120;
        this.swarm(cows ? "cow" : "sheep").add(
          x,
          y - 0.02,
          z,
          heading,
          look,
          seed,
          {
            seen,
            phase: T * 0.8 + seed,
            scale: 0.92 + 0.14 * lifeRandom(seed + 2),
          },
        );
        this.shadows.add(
          x,
          y,
          z,
          heading,
          cows ? 0.33 : 0.25,
          cows ? 0.8 : 0.48,
          cows ? 1.35 : 0.85,
          seen,
        );
      },
    );
    each("flags", built.flags, 400, 12, (x, y, z, code, height, seed, seen) => {
      this.moves = true;
      // ALL FLAGS POINT THE SAME WAY: there is one wind.
      this.swarm("flag").add(
        x,
        y,
        z,
        1.9 + 0.15 * Math.sin(T * 0.23 + seed),
        { first: this.flagOf(code) << 16, second: 0 },
        seed,
        { seen, scale: height, phase: T * 5 + seed },
      );
      this.shadows.add(x, y, z, 0, 0.05, 0.05, height * 0.6, seen * 0.7);
    });
    each(
      "turbines",
      built.turbines,
      5000,
      180,
      (x, y, z, _heading, hub, seed, seen) => {
        this.moves = true;
        this.swarm("turbine").add(
          x,
          y,
          z,
          5.0,
          { first: 0xffffff, second: 0xffffff },
          seed,
          { seen, scale: hub, phase: T * 1.25 + seed },
        );
      },
    );
  }

  /** The row of a pole's flag: its own country, the place's, or none. */
  private flagOf(code: number): number {
    if (code < 0) return flagRow(this.built?.country ?? "");
    return flagRow(String.fromCharCode(64 + (code >> 5), 64 + (code & 31)));
  }

  private putFlock(
    x: number,
    y: number,
    z: number,
    radius: number,
    kind: number,
    seed: number,
  ): void {
    const T = this.time;
    const count =
      kind === 0 ? 9 + Math.floor(lifeRandom(seed) * 9) : kind === 1 ? 26 : 5;
    const swarm = this.swarm("bird");
    for (let i = 0; i < count; i += 1) {
      const own = seed * 3 + i * 17;
      const r1 = lifeRandom(own);
      const r2 = lifeRandom(own + 1);
      const r3 = lifeRandom(own + 2);
      // Pigeons turn together in one cloud; the others each have a circle.
      const tight = kind === 1;
      const speed = tight ? 11 : kind === 0 ? 7.5 : 8;
      const own2 = tight ? radius : radius * (0.45 + 0.75 * r1);
      const spin = tight || r3 < 0.7 ? 1 : -1;
      const place = (t: number): readonly [number, number, number] => {
        const a =
          (spin * t * speed) / own2 +
          (tight ? seed + r1 * 0.32 : r2 * 6.28 + seed);
        const wide =
          own2 *
          (1 + (tight ? (r2 - 0.5) * 0.24 : 0.25 * Math.sin(a * 0.5 + r3 * 6)));
        const cx = tight ? 0 : (r3 - 0.5) * radius * 1.4;
        const cz = tight ? 0 : (lifeRandom(own + 3) - 0.5) * radius * 1.4;
        const high =
          kind === 1
            ? 20 + 6 * Math.sin(a * 0.5 + seed) + r3 * 3.5
            : kind === 0
              ? 7 + 20 * r2 + 4 * Math.sin(t * 0.21 + r1 * 6)
              : 16 + 12 * r2;
        return [
          x + cx + Math.sin(a) * wide,
          y + high,
          z + cz + Math.cos(a) * wide * 0.8,
        ];
      };
      const [px, py, pz] = place(T);
      if (!this.sees(px, py, pz, 1, 600)) continue;
      const [qx, qy, qz] = place(T + 0.12);
      const heading = Math.atan2(qx - px, -(qz - pz));
      // Gulls glide most of the time and beat a few strokes in between.
      const glide = kind === 0 && Math.sin(T * 0.55 + r1 * 40) > -0.35;
      const look =
        kind === 0
          ? { first: 0xf4f4f1, second: r3 < 0.5 ? 0x3b3f44 : 0xa8b0b6 }
          : kind === 1
            ? {
                first: pick([0x8b939b, 0xa7adb3, 0x6d757e, 0xd9dbdb], own),
                second: 0x59626c,
              }
            : { first: 0x25272b, second: 0x1c1d20 };
      this.moves = true;
      swarm.add(px, py, pz, heading, look, own, {
        pitch: Math.atan2(qy - py, Math.hypot(qx - px, qz - pz)),
        roll: -spin * (tight ? 0.45 : 0.32),
        seen: this.fade(px, py, pz, 600),
        beat: glide ? 0 : 1,
        phase: T * (kind === 0 ? 14 : 26) + own,
        scale: kind === 0 ? 1.25 : kind === 1 ? 0.72 : 0.95,
      });
    }
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const { mesh } of this.swarms.values()) mesh.geometry.dispose();
    this.shadows.mesh.geometry.dispose();
    this.material.dispose();
    this.dark.dispose();
    this.glow.dispose();
    this.beams.mesh.geometry.dispose();
    this.uniforms.uLifeFlags.value.dispose();
  }
}
