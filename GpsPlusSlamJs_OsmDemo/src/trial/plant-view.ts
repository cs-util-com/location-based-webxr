/**
 * What grows near the camera, for the plant trials: from the ground's class a
 * metre (`TrialGround`) to grass, flowers, bushes, crops, reeds and stones.
 * The same place always grows the same plants.
 * A trial: no sidecar and no test yet.
 */
import * as THREE from "three";
import {
  TRIAL_AREA_FIELDS,
  TRIAL_AREA_KIND,
  TRIAL_COVER,
  TRIAL_HEIGHT_STEP_M,
  TRIAL_POINT,
  TRIAL_POINT_FIELDS,
  type TrialGround,
} from "osm-h3";

import type { PartShift } from "../held-city.js";
import { PLANT_FIELDS, PlantLayer, type PlantRun } from "./plant-layer.js";
import {
  cereal,
  fern,
  flowers,
  hedge,
  maize,
  reeds,
  rock,
  shrub,
  tuft,
  vine,
} from "./plant-shapes.js";
import { createGroundSurface, type GroundSurface } from "./ground-surface.js";
import { CITY_LAYER_KEY, FORESTS_SHADOW_LAYER } from "../city-shadows.js";
import { TrialTreeView } from "./tree-view.js";

type Rgb = readonly [number, number, number];

/** One tier of tiles: the small plants near by, the larger ones farther. */
interface Tier {
  readonly tileM: number;
  readonly reachM: number;
  readonly tiles: Map<number, ReadonlyMap<string, PlantRun>>;
}

const linear = (hex: number): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const times = (c: Rgb, f: number, g = f, b = f): Rgb => [
  c[0] * f,
  c[1] * g,
  c[2] * b,
];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const YARD: Rgb = [0.33, 0.44, 0.135];
const STRAW = linear(0xd8c98a);
const HEAD_CORN = linear(0xf0e4c0);
const REED_HEAD = linear(0x6b4a2e);
const STONE = linear(0xa39d92);
const SHRUB: readonly Rgb[] = [
  linear(0x4f7030),
  linear(0x5f8038),
  linear(0x6f8d44),
  linear(0x466536),
  linear(0x7d9450),
];
const HEDGE: readonly Rgb[] = [
  linear(0x47682f),
  linear(0x54763a),
  linear(0x3d5c30),
];
const FERN = linear(0x5d8436);
const MEADOW_FLOWERS: readonly Rgb[] = [
  linear(0xf4f1e6),
  linear(0xf2cf3a),
  linear(0xb889c9),
  linear(0xe3603f),
  linear(0x7d94d6),
];
/** Each bed has two of them. */
const BED_FLOWERS: readonly Rgb[] = [
  linear(0xd9364a),
  linear(0xf3c22e),
  linear(0xf7f3ea),
  linear(0xc257a6),
  linear(0x7a55b8),
  linear(0xf08a35),
  linear(0xee8fb0),
];
const VINE = linear(0x6f9138);
const WOOD = linear(0x6b5743);
const MAIZE = linear(0x5f8f35);
const RICE = linear(0x86b84a);
const BEET = linear(0x4c8038);
const RAPE = linear(0xe8cf3e);

/** Every shape, how many of it are drawn at most, and whether it is closed. */
const LAYERS: readonly (readonly [
  string,
  () => THREE.BufferGeometry,
  boolean,
  number,
])[] = [
  ["lawn", () => tuft(10, 0.16, 0.07, 0.74, 3).build(), false, 40000],
  ["grass", () => tuft(10, 0.4, 0.06, 0.62, 4).build(), false, 30000],
  ["flower", () => flowers(5, 0.1).build(), false, 7000],
  ["bed", () => flowers(9, 0.105, 6, 8).build(), false, 15000],
  ["shrub", () => shrub(11, false).build(), true, 4000],
  ["hedge", () => hedge(12).build(), true, 4000],
  ["fern", () => fern().build(), false, 5000],
  ["cereal", () => cereal().build(), false, 24000],
  ["maize", () => maize().build(), false, 6000],
  ["beet", () => tuft(8, 0.34, 0.24, 0.62, 7).build(), false, 8000],
  ["vine", () => vine().build(), true, 9000],
  ["reed", () => reeds().build(), false, 4000],
  ["rock", () => rock(13).build(), true, 3000],
];

/** Which key of the link shows a shape. */
export const TRY_OF: Readonly<Record<string, string>> = {
  lawn: "grass",
  grass: "grass",
  flower: "flowers",
  bed: "flowers",
  shrub: "bushes",
  hedge: "bushes",
  fern: "forest",
  cereal: "crops",
  maize: "crops",
  beet: "crops",
  vine: "vines",
  reed: "banks",
  rock: "banks",
};

const hash = (x: number, y: number, salt: number): number => {
  let h =
    (Math.imul(x, 0x9e3779b1) ^
      Math.imul(y, 0x85ebca77) ^
      Math.imul(salt, 0xc2b2ae3d)) >>>
    0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
};

/** Smooth patches, 0 to 1, about `sizeM` across. */
const patches = (x: number, y: number, sizeM: number, salt: number): number => {
  const [u, v] = [x / sizeM, y / sizeM];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const s = (t: number) => t * t * (3 - 2 * t);
  const [a, b] = [s(u - i), s(v - j)];
  const at = (p: number, q: number) => hash(i + p, j + q, salt);
  return (
    (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) +
    (at(0, 1) * (1 - a) + at(1, 1) * a) * b
  );
};

/** Collects the plants of one tile. */
class Sower {
  private readonly runs = new Map<string, number[][]>();
  constructor(private readonly wanted: ReadonlySet<string>) {}

  has(shape: string): boolean {
    return this.wanted.has(shape);
  }

  add(
    shape: string,
    at: Rgb,
    turn: number,
    [wide, tall, deep]: Rgb,
    reach: number,
    leaf: Rgb,
    head: Rgb = leaf,
  ): void {
    let run = this.runs.get(shape);
    if (run === undefined) this.runs.set(shape, (run = []));
    run.push([...at, turn, wide, tall, reach, deep, ...leaf, ...head]);
  }

  done(): ReadonlyMap<string, PlantRun> {
    return new Map(
      [...this.runs].map(([shape, plants]) => {
        plants.sort((a, b) => b[6]! - a[6]!);
        const data = new Float32Array(plants.length * PLANT_FIELDS);
        plants.forEach((p, i) => data.set(p, i * PLANT_FIELDS));
        return [shape, { data, count: plants.length }];
      }),
    );
  }
}

export class PlantView {
  readonly object = new THREE.Group();
  private readonly layers = new Map<string, PlantLayer>();
  private readonly trees = new TrialTreeView();
  readonly surface: GroundSurface = createGroundSurface();
  private tries: ReadonlySet<string>;
  private built: TrialGround | undefined;
  private fine: Tier = { tileM: 16, reachM: 95, tiles: new Map() };
  private coarse: Tier = { tileM: 48, reachM: 340, tiles: new Map() };
  private palette: readonly Rgb[] = [];
  private world = { x: 0, y: 0 };
  private pointsAt = new Map<number, number[]>();
  private chosen: { eye: THREE.Vector3; look: THREE.Vector3 } | undefined;
  lastMs = 0;

  constructor(parent: THREE.Object3D, tries: readonly string[]) {
    this.object.name = "trial-plants";
    this.tries = new Set(tries);
    for (const [name, shape, isSolid, room] of LAYERS) {
      const layer = new PlantLayer(name, shape(), isSolid, room);
      this.layers.set(name, layer);
      layer.mesh.userData[CITY_LAYER_KEY] = FORESTS_SHADOW_LAYER;
      this.object.add(layer.mesh);
    }
    this.object.add(this.trees.object);
    parent.add(this.object);
  }

  setTries(names: readonly string[]): void {
    this.tries = new Set(names);
    this.fine.tiles.clear();
    this.coarse.tiles.clear();
    this.chosen = undefined;
    this.trees.object.visible = this.tries.has("trees");
    this.surface.setLevel(
      this.tries.has("surface") ? 2 : this.tries.has("gardens") ? 1 : 0,
    );
  }

  get castsTreeShadows(): boolean {
    return this.tries.has("treeshadow");
  }

  get showsTrees(): boolean {
    return this.tries.has("trees") && this.trees.count > 0;
  }

  stats(): Record<string, unknown> {
    const shown = [...this.layers.values()].filter((l) => l.count > 0);
    return {
      drawCalls: shown.length,
      plants: Object.fromEntries(shown.map((l) => [l.name, l.count])),
      triangles: shown.reduce((sum, l) => sum + l.triangles, 0),
      chooseMs: Math.round(this.lastMs * 10) / 10,
      tiles: this.fine.tiles.size + this.coarse.tiles.size,
      trees: this.showsTrees ? this.trees.stats() : undefined,
    };
  }

  show(built: TrialGround | undefined, shift: PartShift | undefined): void {
    if (built !== undefined && built !== this.built) {
      this.built = built;
      this.fine.tiles.clear();
      this.coarse.tiles.clear();
      this.chosen = undefined;
      this.palette = built.palette.map(linear);
      const east = 111320 * Math.cos((built.latDeg * Math.PI) / 180);
      this.world = {
        x: Math.round(built.lngDeg * east),
        y: Math.round(built.latDeg * 111200),
      };
      this.pointsAt = new Map();
      const { points } = built;
      for (let i = 0; i < points.length; i += TRIAL_POINT_FIELDS) {
        const key = this.tileKey(this.coarse, points[i + 1]!, points[i + 3]!);
        const list = this.pointsAt.get(key);
        if (list === undefined) this.pointsAt.set(key, [i]);
        else list.push(i);
      }
      this.trees.build(built.trees);
      this.surface.setGround(built);
    }
    if (shift !== undefined) {
      this.object.position.set(shift.x, shift.up, -shift.y);
      this.surface.setShift(shift.x, -shift.y);
    }
    this.setTries([...this.tries]);
  }

  private tileKey(tier: Tier, x: number, y: number): number {
    const { originX, originY } = this.built!;
    return (
      Math.floor((y - originY) / tier.tileM) * 4096 +
      Math.floor((x - originX) / tier.tileM)
    );
  }

  /** Once per frame, before it is drawn. */
  follow(camera: THREE.PerspectiveCamera, isWanted: boolean): void {
    this.object.visible = isWanted && this.built !== undefined;
    if (!this.object.visible) return;
    this.object.updateWorldMatrix(true, false);
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const look = camera.getWorldDirection(new THREE.Vector3());
    if (this.showsTrees)
      this.trees.follow(this.object.worldToLocal(eye.clone()));
    if (
      this.chosen !== undefined &&
      this.chosen.eye.distanceTo(eye) < 2.5 &&
      this.chosen.look.dot(look) > 0.995
    ) {
      return;
    }
    const from = performance.now();
    this.chosen = { eye, look };
    for (const layer of this.layers.values()) layer.begin();
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    this.choose(this.fine, frustum, this.object.worldToLocal(eye.clone()));
    this.choose(this.coarse, frustum, this.object.worldToLocal(eye.clone()));
    for (const layer of this.layers.values()) layer.end();
    this.lastMs = performance.now() - from;
  }

  private choose(tier: Tier, frustum: THREE.Frustum, eye: THREE.Vector3): void {
    const { originX, originY, side } = this.built!;
    const { tileM, reachM } = tier;
    const last = Math.floor(side / tileM) - 1;
    const span = (from: number, at: number): [number, number] => [
      Math.max(0, Math.floor((at - reachM - from) / tileM)),
      Math.min(last, Math.floor((at + reachM - from) / tileM)),
    ];
    const [c0, c1] = span(originX, eye.x);
    const [r0, r1] = span(originY, -eye.z);
    const sphere = new THREE.Sphere();
    const near: (readonly [number, number, number])[] = [];
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        const x = originX + (c + 0.5) * tileM;
        const y = originY + (r + 0.5) * tileM;
        const up = this.heightAt(x, y);
        const away =
          Math.hypot(x - eye.x, up - eye.y, -y - eye.z) - tileM * 0.72;
        if (away > reachM) continue;
        sphere.center.set(x, up, -y).add(this.object.position);
        sphere.radius = tileM * 0.78 + 3 + Math.max(0, away) * 0.09;
        if (!frustum.intersectsSphere(sphere)) continue;
        near.push([away, r, c]);
      }
    }
    // The nearest first: where a shape's room ends, the far ones are left out.
    near.sort((a, b) => a[0] - b[0]);
    for (const [away, r, c] of near) {
      const key = r * 4096 + c;
      let tile = tier.tiles.get(key);
      if (tile === undefined) {
        tile = tier === this.fine ? this.sowFine(r, c) : this.sowCoarse(r, c);
        if (tier.tiles.size > 900) tier.tiles.clear();
        tier.tiles.set(key, tile);
      }
      for (const [shape, run] of tile) {
        let [lo, hi] = [0, run.count];
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (run.data[mid * PLANT_FIELDS + 6]! > away) lo = mid + 1;
          else hi = mid;
        }
        this.layers.get(shape)!.add(run, lo);
      }
    }
  }

  private heightAt(x: number, y: number): number {
    const { originX, originY, heights, side } = this.built!;
    const n = Math.floor(side / TRIAL_HEIGHT_STEP_M) + 1;
    const u = Math.min(n - 1.001, Math.max(0, (x - originX) / 4));
    const v = Math.min(n - 1.001, Math.max(0, (y - originY) / 4));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    const at = (p: number, q: number) => heights[(j + q) * n + i + p]!;
    return (
      (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) +
      (at(0, 1) * (1 - a) + at(1, 1) * a) * b
    );
  }

  private wanted(): Sower {
    return new Sower(
      new Set(
        LAYERS.map(([name]) => name).filter(
          (name) =>
            (name === "shrub" && this.tries.has("forest")) ||
            this.tries.has(TRY_OF[name]!) ||
            (this.tries.has("gardens") &&
              (name === "shrub" || name === "lawn")),
        ),
      ),
    );
  }

  /** The ground at a point: its class's name, its colour and its area. */
  private groundAt(x: number, y: number) {
    const b = this.built!;
    const c = Math.floor(x - b.originX);
    const r = Math.floor(y - b.originY);
    if (c < 0 || r < 0 || c >= b.side || r >= b.side) return undefined;
    const at = r * b.side + c;
    const value = b.cover[at]!;
    const id = b.area[at]!;
    return { value, id, name: this.nameOf(value) };
  }

  private nameOf(value: number): string {
    if (value === 0) return "open";
    const names = this.built!.classNames;
    if (value <= names.length) return names[value - 1]!;
    if (value < names.length + 11) return "farmland";
    if (value < names.length + 15) return "meadow";
    if (value < names.length + 17) return "edge";
    return (
      Object.entries(TRIAL_COVER).find(([, v]) => v === value)?.[0] ?? "taken"
    );
  }

  private areaOf(id: number) {
    const at = id * TRIAL_AREA_FIELDS;
    const { areas } = this.built!;
    return {
      ux: areas[at]!,
      uy: areas[at + 1]!,
      kind: areas[at + 2]!,
      seed: areas[at + 3]!,
    };
  }

  private spot(x: number, y: number, sink = 0.02): Rgb {
    return [x, this.heightAt(x, y) - sink, -y];
  }

  /** Grass, flowers, ferns and the low crops of one tile. */
  private sowFine(row: number, col: number): ReadonlyMap<string, PlantRun> {
    const out = this.wanted();
    const { originX, originY } = this.built!;
    const { tileM } = this.fine;
    const x0 = originX + col * tileM;
    const y0 = originY + row * tileM;
    const fields = new Set<number>();
    for (let j = 0; j < tileM; j += 1) {
      for (let i = 0; i < tileM; i += 1) {
        const [x, y] = [x0 + i, y0 + j];
        const g = this.groundAt(x + 0.5, y + 0.5);
        if (g === undefined || g.name === "taken") continue;
        if (g.name === "farmland") {
          if (g.id > 0) fields.add(g.id);
          continue;
        }
        this.sowGrass(out, x, y, g.name, g.value);
      }
    }
    if (out.has("cereal")) {
      for (const id of fields) this.sowField(out, id, x0, y0, tileM, false);
    }
    return out.done();
  }

  private sowGrass(
    out: Sower,
    x: number,
    y: number,
    name: string,
    value: number,
  ): void {
    const [wx, wy] = [x + this.world.x, y + this.world.y];
    const isLawn = [
      "yard",
      "grass",
      "park",
      "cemetery",
      "sport",
      "allotments",
      "playground",
      "institutional",
    ].includes(name);
    const isTall = [
      "open",
      "meadow",
      "edge",
      "orchard",
      "wetland",
      "scrub",
      "bank",
    ].includes(name);
    const base =
      name === "yard"
        ? YARD
        : (this.palette[value < this.palette.length ? value : 0] ??
          this.palette[0]!);
    const wild = patches(wx, wy, 9, 1);
    const hasLawn =
      name === "yard"
        ? this.tries.has("gardens")
        : this.tries.has("grass") && name !== "institutional";
    if (isLawn && hasLawn) {
      for (let k = 0; k < 9; k += 1) {
        const [a, b, c, d] = [0, 1, 2, 3].map((s) =>
          hash(wx, wy, 10 + k * 5 + s),
        ) as [number, number, number, number];
        // TUFTS where the mower does not come: patches grow higher.
        const tall = 0.06 + 0.06 * d + 0.08 * Math.max(0, wild - 0.55);
        const wide = 0.27 + 0.26 * (1 - c);
        out.add(
          "lawn",
          this.spot(x + a, y + b),
          a * 40,
          [wide, tall, wide],
          48 * (1 - 0.72 * c),
          times(base, 0.94 + 0.14 * d, 0.97 + 0.12 * d, 0.9),
        );
      }
    }
    if (isTall && out.has("grass")) {
      const count = name === "scrub" ? 4 : 6;
      for (let k = 0; k < count; k += 1) {
        const [a, b, c, d] = [0, 1, 2, 3].map((s) =>
          hash(wx, wy, 60 + k * 5 + s),
        ) as [number, number, number, number];
        const tall = 0.12 + 0.2 * wild + 0.14 * d;
        const wide = 0.42 + 0.4 * (1 - c);
        out.add(
          "grass",
          this.spot(x + a, y + b),
          a * 40,
          [wide, tall, wide],
          78 * (1 - 0.74 * c),
          mix(
            times(base, 0.92 + 0.16 * d),
            STRAW,
            0.08 * d + 0.12 * Math.max(0, wild - 0.5),
          ),
        );
      }
    }
    if (out.has("flower")) {
      // FLOWERS IN DRIFTS, one kind mostly to a drift.
      const drift = patches(wx, wy, 14, 2);
      const share = isTall
        ? Math.max(0, drift - 0.42) * 2.4
        : isLawn && name !== "sport"
          ? Math.max(0, drift - 0.62) * 0.9
          : 0;
      if (name !== "wetland" && hash(wx, wy, 120) < share) {
        const pick = Math.floor(
          patches(wx, wy, 22, 3) * 7 + hash(wx, wy, 121) * 1.6,
        );
        const [a, b, c] = [122, 123, 124].map((s) => hash(wx, wy, s)) as [
          number,
          number,
          number,
        ];
        const tall = isLawn ? 0.13 + 0.05 * c : 0.34 + 0.24 * c;
        const wide = isLawn ? 0.3 : 0.65;
        out.add(
          "flower",
          this.spot(x + a, y + b),
          a * 40,
          [wide, tall, wide],
          85 * (1 - 0.6 * c),
          times(base, 0.95),
          isLawn && pick % 2 === 0
            ? MEADOW_FLOWERS[0]
            : MEADOW_FLOWERS[pick % MEADOW_FLOWERS.length],
        );
      }
    }
    if (name === "wood" && out.has("fern")) {
      const thick = patches(wx, wy, 11, 4);
      for (let k = 0; k < 2; k += 1) {
        const [a, b, c, d] = [0, 1, 2, 3].map((s) =>
          hash(wx, wy, 130 + k * 5 + s),
        ) as [number, number, number, number];
        if (d > Math.max(0.06, (thick - 0.36) * 1.6)) continue;
        const wide = 0.7 + 0.7 * c;
        out.add(
          "fern",
          this.spot(x + a, y + b),
          a * 40,
          [wide, 0.3 + 0.35 * c, wide],
          92 * (1 - 0.6 * b),
          times(FERN, 0.75 + 0.4 * c),
        );
      }
    }
  }

  /** What a field grows: as mapped, else by its seed and how warm it is. */
  private cropOf(id: number, value: number) {
    const { kind, seed } = this.areaOf(id);
    const lat = Math.abs(this.built!.latDeg);
    const K = TRIAL_AREA_KIND;
    // EACH PARCEL HAS ITS OWN COLOUR, and with it its own crop.
    const tone = value - this.built!.classNames.length - 1;
    const pick = (seed * 97 + tone * 0.37) % 1;
    if (kind === K.maize) return "maize";
    if (kind === K.cereal) return "cereal";
    if (kind === K.rice) return "rice";
    if (lat < 28) return pick < 0.45 ? "rice" : pick < 0.75 ? "maize" : "beet";
    if (pick < 0.42) return "cereal";
    if (pick < 0.62) return "maize";
    if (pick < 0.8) return "beet";
    return pick < 0.88 ? "rape" : "cereal";
  }

  /** The rows of a field that cross one tile. */
  private sowField(
    out: Sower,
    id: number,
    x0: number,
    y0: number,
    tileM: number,
    isCoarse: boolean,
  ): void {
    const { ux, uy, kind } = this.areaOf(id);
    const isVine = kind === TRIAL_AREA_KIND.vineyard;
    const [mx, my] = [x0 + tileM / 2, y0 + tileM / 2];
    const reach = tileM * 0.71;
    const [rowM, stepM] = isVine
      ? [2, 1.05]
      : isCoarse
        ? [0.8, 0.42]
        : [0.36, 0.3];
    const [wx, wy] = [mx + this.world.x, my + this.world.y];
    const u0 = wx * ux + wy * uy;
    const v0 = -wx * uy + wy * ux;
    const turn = Math.atan2(uy, ux);
    for (
      let n = Math.ceil((v0 - reach) / rowM);
      n * rowM < v0 + reach;
      n += 1
    ) {
      for (
        let m = Math.ceil((u0 - reach) / stepM);
        m * stepM < u0 + reach;
        m += 1
      ) {
        const [du, dv] = [m * stepM - u0, n * rowM - v0];
        const x = mx + du * ux - dv * uy;
        const y = my + du * uy + dv * ux;
        if (x < x0 || y < y0 || x >= x0 + tileM || y >= y0 + tileM) continue;
        const g = this.groundAt(x, y);
        if (g === undefined || g.id !== id) continue;
        if (g.name === "taken" || g.name === "edge") continue;
        const [a, b, c] = [1, 2, 3].map((s) => hash(m, n, id * 7 + s)) as [
          number,
          number,
          number,
        ];
        const at = this.spot(x + (a - 0.5) * 0.06, y + (b - 0.5) * 0.06);
        if (isVine) {
          out.add(
            "vine",
            at,
            turn,
            [1.12, 1.55 + 0.25 * c, 1],
            330 * (1 - 0.3 * b),
            times(VINE, 0.85 + 0.3 * c),
            WOOD,
          );
          continue;
        }
        const crop = this.cropOf(id, g.value);
        const base = this.palette[g.value] ?? this.palette[0]!;
        if (isCoarse) {
          if (crop !== "maize") continue;
          out.add(
            "maize",
            at,
            a * 6.3,
            [1, 1.7 + 0.5 * c, 1],
            170 * (1 - 0.78 * b),
            times(MAIZE, 0.85 + 0.3 * c),
            HEAD_CORN,
          );
          continue;
        }
        if (crop === "maize") continue;
        const far = 78 * (1 - 0.76 * b);
        if (crop === "beet") {
          if (m % 2 !== 0 || n % 2 !== 0) continue;
          out.add(
            "beet",
            at,
            a * 6.3,
            [0.55, 0.24 + 0.1 * c, 0.55],
            far,
            times(BEET, 0.85 + 0.35 * c),
          );
          continue;
        }
        const isRice = crop === "rice";
        out.add(
          "cereal",
          at,
          a * 6.3,
          [0.42, (isRice ? 0.5 : 0.75) + 0.14 * c, 0.42],
          far,
          isRice ? times(RICE, 0.85 + 0.25 * c) : mix(base, STRAW, 0.7),
          isRice
            ? times(RICE, 1.1)
            : crop === "rape"
              ? RAPE
              : times(HEAD_CORN, 0.9 + 0.2 * c),
        );
      }
    }
  }

  /** Bushes, hedges, beds, vines, maize, reeds and stones of one tile. */
  private sowCoarse(row: number, col: number): ReadonlyMap<string, PlantRun> {
    const out = this.wanted();
    const { originX, originY } = this.built!;
    const { tileM } = this.coarse;
    const x0 = originX + col * tileM;
    const y0 = originY + row * tileM;
    const rows = new Set<number>();
    for (let j = 0; j < tileM; j += 1) {
      for (let i = 0; i < tileM; i += 1) {
        const [x, y] = [x0 + i, y0 + j];
        const g = this.groundAt(x + 0.5, y + 0.5);
        if (g === undefined || g.name === "taken") continue;
        if (g.id > 0) {
          const { kind } = this.areaOf(g.id);
          if (kind === TRIAL_AREA_KIND.vineyard) rows.add(g.id);
          else if (g.name === "farmland") rows.add(g.id);
        }
        this.sowBushes(out, x, y, g.name, g.id);
      }
    }
    for (const id of rows) {
      const isVine = this.areaOf(id).kind === TRIAL_AREA_KIND.vineyard;
      if (isVine ? out.has("vine") : out.has("maize")) {
        this.sowField(out, id, x0, y0, tileM, true);
      }
    }
    this.sowPoints(out, row, col);
    return out.done();
  }

  private bush(
    out: Sower,
    x: number,
    y: number,
    size: number,
    seed: number,
    tone = 1,
  ): void {
    const leaf = SHRUB[Math.floor(seed * 4.99)]!;
    out.add(
      "shrub",
      this.spot(x, y, 0.05 + size * 0.13),
      seed * 40,
      [size * 1.35, size, size * 1.25],
      330 * (0.45 + 0.55 * Math.min(1, size / 1.6)),
      times(leaf, tone * (0.88 + 0.24 * ((seed * 13) % 1))),
    );
  }

  private sowBushes(
    out: Sower,
    x: number,
    y: number,
    name: string,
    id: number,
  ): void {
    const [wx, wy] = [x + this.world.x, y + this.world.y];
    const [a, b, c, d] = [0, 1, 2, 3].map((s) => hash(wx, wy, 200 + s)) as [
      number,
      number,
      number,
      number,
    ];
    if (this.tries.has("bushes")) {
      if (name === "scrub" && d < 0.2 * (0.35 + patches(wx, wy, 12, 5))) {
        this.bush(out, x + a, y + b, 0.7 + 1.5 * c * c, c);
      } else if (name === "shrubbery" && d < 0.55) {
        this.bush(out, x + a, y + b, 0.6 + 0.7 * c, c);
      } else if (
        name === "park" &&
        d < 0.09 * Math.max(0, patches(wx, wy, 17, 6) - 0.66) * 6
      ) {
        // GROUPS, as a gardener plants them.
        this.bush(out, x + a, y + b, 0.7 + 0.9 * c, c);
      }
    }
    // THE EDGE OF A WOOD is closed by bushes, not a row of bare trunks.
    if (name === "wood" && this.tries.has("forest")) {
      const isEdge = [
        [3, 0],
        [-3, 0],
        [0, 3],
        [0, -3],
      ].some(([dx, dy]) => {
        const g = this.groundAt(x + 0.5 + dx!, y + 0.5 + dy!);
        return g !== undefined && g.name !== "wood" && g.name !== "taken";
      });
      if (d < (isEdge ? 0.2 : 0.012)) {
        this.bush(out, x + a, y + b, 0.8 + 1.4 * c, c, isEdge ? 0.9 : 0.75);
      }
    }
    if (name === "flowerbed" && out.has("bed")) {
      const { seed, ux, uy } = this.areaOf(id);
      for (let k = 0; k < 4; k += 1) {
        const [p, q, r, s] = [0, 1, 2, 3].map((n) =>
          hash(wx, wy, 220 + k * 5 + n),
        ) as [number, number, number, number];
        // STRIPES of two colours along the bed.
        const across = -(wx + p) * uy + (wy + q) * ux;
        const isSecond = Math.floor(across / 0.9) % 2 === 0;
        const n = BED_FLOWERS.length;
        const first = Math.floor(seed * n);
        const other = (first + 1 + (Math.floor(seed * 31) % (n - 1))) % n;
        out.add(
          "bed",
          this.spot(x + p, y + q),
          p * 40,
          [0.72, 0.26 + 0.16 * r, 0.72],
          240 * (1 - 0.7 * s),
          times(BEET, 1.1),
          times(BED_FLOWERS[isSecond ? other : first]!, 0.85 + 0.25 * r),
        );
      }
    }
    if (name === "bank" || name === "reeds") {
      const thick = name === "reeds" ? 1 : patches(wx, wy, 13, 7);
      if (thick > 0.5 && out.has("reed")) {
        for (let k = 0; k < 2; k += 1) {
          const [p, q, r] = [0, 1, 2].map((n) =>
            hash(wx, wy, 250 + k * 4 + n),
          ) as [number, number, number];
          const wide = 0.75 + 0.35 * r;
          out.add(
            "reed",
            this.spot(x + p, y + q, 0.08),
            p * 40,
            [wide, 1.1 + 0.9 * r * thick, wide],
            200 * (1 - 0.6 * q),
            mix(times(BEET, 1.35), STRAW, 0.25 + 0.3 * r),
            REED_HEAD,
          );
        }
      } else if (thick < 0.36 && d < 0.3 && out.has("rock")) {
        this.stone(out, x + a, y + b, 0.25 + 0.6 * c * c, c);
      }
    }
    if (out.has("rock")) {
      if ((name === "rock" && d < 0.1) || (name === "scree" && d < 0.5)) {
        this.stone(
          out,
          x + a,
          y + b,
          name === "rock" ? 0.5 + 1.8 * c * c : 0.2 + 0.4 * c,
          c,
        );
      }
    }
  }

  private stone(out: Sower, x: number, y: number, size: number, c: number) {
    out.add(
      "rock",
      this.spot(x, y, size * 0.12),
      c * 40,
      [size * 1.3, size * 0.75, size],
      240 * Math.min(1, 0.35 + size * 0.5),
      times(STONE, 0.8 + 0.3 * c),
    );
  }

  private sowPoints(out: Sower, row: number, col: number): void {
    const { points } = this.built!;
    for (const i of this.pointsAt.get(row * 4096 + col) ?? []) {
      const [kind, x, up, y, turn, long, tall, seed] = points.subarray(
        i,
        i + TRIAL_POINT_FIELDS,
      ) as unknown as readonly [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const at: Rgb = [x, up - 0.06, -y];
      if (kind === TRIAL_POINT.hedge && out.has("hedge")) {
        out.add(
          "hedge",
          at,
          turn,
          [long * 1.03, tall * (0.97 + 0.07 * seed), 0.95],
          330,
          times(HEDGE[0]!, 0.94 + 0.16 * seed),
        );
      } else if (kind === TRIAL_POINT.shrub && this.tries.has("bushes")) {
        this.bush(out, x, y, 0.9 + 0.8 * seed, seed);
      } else if (kind === TRIAL_POINT.wall && this.tries.has("gardens")) {
        // BY THE HOUSE: only where its own ground is no town street.
        const g = this.groundAt(x, y);
        if (g === undefined) continue;
        const isGarden = [
          "residential",
          "yard",
          "open",
          "grass",
          "allotments",
        ].includes(g.name);
        if (!isGarden || tall > 420) continue;
        const group = patches(x + this.world.x, y + this.world.y, 5, 8);
        if (group < 0.52) continue;
        this.bush(out, x, y, 0.55 + 0.75 * seed * seed + 0.2 * group, seed);
      }
    }
  }

  dispose(): void {
    this.object.removeFromParent();
  }
}
