/**
 * Where the windows of every wall are: twelve bytes per vertex that a shader
 * turns into windows, for the finished meshes of the building volumes.
 *
 * AFTER THE MESHERS, NOT IN THEM. Two meshers draw walls (`extrude.ts` and
 * `invented-roofs.ts`) through one function, `addWalls`, which writes a wall
 * as four vertices in a fixed order. This file finds those quads again in the
 * finished mesh, so neither mesher knows about windows and a build without
 * them is byte for byte what it was.
 *
 * WHOLE WINDOWS ONLY, SOLVED HERE. A wall's length is divided into a whole
 * number of bays and its height into whole floors on the CPU, where a test can
 * read them. The shader gets coordinates in bays and floors, so a window can
 * never be cut by a corner or an eave.
 *
 * ONE FRONT PER STRAIGHT RUN. Mappers put corners on straight walls (a
 * neighbour's corner, a gate) and draw round towers as many short walls.
 * Neighbouring walls that turn by less than {@link MAX_BEND_DEG} share one
 * front, so the windows run on across them.
 *
 * @see wall-fronts.ts.md
 */

import type { OsmFeatureKey, OsmTags } from "../model/osm-feature.js";
import type { BuildingVolume } from "./buildings.js";
import {
  chooseFront,
  FRONT_GROUND,
  FRONT_PATTERN,
  type FrontChoice,
} from "./front-rules.js";
import { unit } from "./stable-jitter.js";

/** Bytes per vertex of {@link WallFronts} data. */
export const WALL_FRONT_BYTES = 12;
/** Steps per bay and per floor in the packed coordinates. */
export const FRONT_STEPS = 64;
/** The packed ground-floor ratio's steps per floor height. */
export const GROUND_RATIO_STEPS = 32;

/**
 * One mesh's packed fronts.
 *
 * Per vertex, little endian: Int16 bay coordinate and Int16 floor coordinate
 * (both in 1/{@link FRONT_STEPS}), then eight bytes: number of bays, number of
 * upper floors, ground floor height (1/{@link GROUND_RATIO_STEPS} of a floor),
 * style (pattern in bits 0-2, a door in bit 3, ground floor in 4-5, light in 6-7), and in 1/255
 * the window's width (of a bay), its height and sill (of a floor) and the
 * front's own random number. All zero means a smooth surface.
 *
 * The bay coordinate runs from 0 at the first bay to the number of bays; what
 * lies outside is the margin at the corner or a wall shared with a neighbour.
 * The floor coordinate is 0 at the top of the ground floor.
 */
export type WallFronts = Uint8Array;

/** Walls bent less than this are one front: a round tower, a mapped kink. */
const MAX_BEND_DEG = 20;
/** Smooth wall kept at each end of a front, metres. */
const CORNER_MARGIN_M = 0.45;
/** Two walls this close, facing each other, are a shared wall. */
const SHARED_GAP_M = 0.5;
/**
 * A neighbour hides a wall above its own roof too, as fire walls are blank,
 * unless this building is more than this many metres higher: a tower beside a
 * shop has windows above the shop.
 */
const FIRE_WALL_M = 12;
/** A volume with less ground than this has no room behind its walls. */
const PILLAR_M2 = 5;
/** The dot product of two walls' normals below which they face each other. */
const FACING = -0.97;
/** A window narrower or lower than this is left out, metres. */
const MIN_WINDOW_M = 0.45;
/** The steepest a wall of the mesh may lean and still be a wall. */
const VERTICAL_EPS = 1e-3;
/**
 * A front with less free wall than this share of its volume's longest, and
 * less than {@link END_MAX_M}, is a narrow end: no shop front, no gates, and
 * no windows where the type has bare ends. A plan of more than
 * {@link END_MAX_FRONTS} fronts is stepped or has a courtyard, and its short
 * walls are parts of a front, not ends.
 */
const END_SHARE = 0.55;
const END_MAX_M = 14;
const END_MAX_FRONTS = 6;
/** The style bit of a front with a door in one of its ground-floor bays. */
export const FRONT_DOOR = 8;
const CELL_M = 6;
/** More cells than any build is wide, so a cell has one number. */
const CELLS_ACROSS = 1 << 20;
const WARM_LATITUDE_DEG = 38;

interface Wall {
  /** Its first vertex in the mesh; the quad is this one and the next three. */
  readonly at: number;
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly nx: number;
  readonly nz: number;
  readonly length: number;
  readonly top: number;
  readonly root: string;
}

/** Whether the four vertices from `o` on are one wall as `addWalls` writes it. */
function isWallQuad(
  { positions: p, normals: n }: BuildingVolume["mesh"],
  o: number,
  base: number,
): boolean {
  return (
    Math.abs(n[o + 1]!) < VERTICAL_EPS &&
    p[o + 1] === base &&
    p[o + 4] === base &&
    p[o + 7]! > base &&
    p[o + 7] === p[o + 10] &&
    p[o] === p[o + 9] &&
    p[o + 2] === p[o + 11]
  );
}

/** The walls of one volume in mesh order, standing on its lowest height. */
function wallsOf(volume: BuildingVolume, root: string): Wall[] {
  const { positions: p, normals: n } = volume.mesh;
  let base = Infinity;
  for (let i = 1; i < p.length; i += 3) base = Math.min(base, p[i]!);
  const walls: Wall[] = [];
  const count = p.length / 3;
  const inRoof = (i: number): boolean =>
    volume.roofVertexRanges.some((r) => i >= r.start && i < r.end);
  let i = 0;
  while (i + 3 < count) {
    const o = i * 3;
    if (inRoof(i) || !isWallQuad(volume.mesh, o, base)) {
      i += 1;
      continue;
    }
    const ax = p[o]!;
    const az = p[o + 2]!;
    const bx = p[o + 3]!;
    const bz = p[o + 5]!;
    walls.push({
      at: i,
      ax,
      az,
      bx,
      bz,
      nx: n[o]!,
      nz: n[o + 2]!,
      length: Math.hypot(bx - ax, bz - az),
      top: p[o + 7]!,
      root,
    });
    i += 4;
  }
  return walls;
}

/** All walls by map cell, to find what a wall touches. */
class WallGrid {
  private readonly cells = new Map<number, Wall[]>();

  add(wall: Wall): void {
    for (const key of cellsAlong(wall)) {
      const list = this.cells.get(key);
      if (list === undefined) this.cells.set(key, [wall]);
      else list.push(wall);
    }
  }

  /** The walls near `wall` that face it, some of them more than once. */
  facing(wall: Wall): Wall[] {
    const found: Wall[] = [];
    for (const key of cellsAlong(wall)) {
      for (const other of this.cells.get(key) ?? []) {
        if (wall.nx * other.nx + wall.nz * other.nz < FACING) found.push(other);
      }
    }
    return found;
  }
}

/**
 * The cells a wall runs through, widened by the shared gap. Cut into pieces
 * of a cell's length, so a long slanted wall does not claim its whole box.
 */
function cellsAlong(wall: Wall): Set<number> {
  const cells = new Set<number>();
  const steps = Math.max(1, Math.ceil(wall.length / CELL_M));
  const dx = (wall.bx - wall.ax) / steps;
  const dz = (wall.bz - wall.az) / steps;
  for (let k = 0; k < steps; k++) {
    const x = wall.ax + k * dx;
    const z = wall.az + k * dz;
    const toX = cellOf(Math.max(x, x + dx) + SHARED_GAP_M);
    const toZ = cellOf(Math.max(z, z + dz) + SHARED_GAP_M);
    for (let cx = cellOf(Math.min(x, x + dx) - SHARED_GAP_M); cx <= toX; cx++) {
      for (
        let cz = cellOf(Math.min(z, z + dz) - SHARED_GAP_M);
        cz <= toZ;
        cz++
      ) {
        cells.add(cx * CELLS_ACROSS + cz);
      }
    }
  }
  return cells;
}

const cellOf = (m: number): number => Math.floor(m / CELL_M);

type Span = readonly [from: number, to: number];

/** The stretch of `wall`, in metres from its start, that the facing `other` covers. */
function touching(wall: Wall, other: Wall): Span | undefined {
  const dx = (wall.bx - wall.ax) / wall.length;
  const dz = (wall.bz - wall.az) / wall.length;
  const along = (x: number, z: number): number =>
    (x - wall.ax) * dx + (z - wall.az) * dz;
  const off = (x: number, z: number): number =>
    Math.abs((x - wall.ax) * wall.nx + (z - wall.az) * wall.nz);
  // `other` runs the opposite way, so its end comes first.
  const from = Math.max(0, along(other.bx, other.bz));
  const to = Math.min(wall.length, along(other.ax, other.az));
  if (to - from < 0.3) return undefined;
  const gap = Math.min(off(other.ax, other.az), off(other.bx, other.bz));
  return gap <= SHARED_GAP_M ? [from, to] : undefined;
}

/** The parts of `wall` another building stands against. */
function sharedSpans(wall: Wall, grid: WallGrid): Span[] {
  const spans: Span[] = [];
  for (const other of grid.facing(wall)) {
    if (other.root === wall.root) continue;
    if (wall.top - other.top > FIRE_WALL_M) continue;
    const span = touching(wall, other);
    if (span !== undefined) spans.push(span);
  }
  return spans;
}

/** The longest stretch of 0..length that no span covers. */
function longestFree(length: number, spans: readonly Span[]): Span {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  let best: Span = [0, 0];
  let at = 0;
  for (const [from, to] of [...sorted, [length, length] as const]) {
    if (from - at > best[1] - best[0]) best = [at, from];
    at = Math.max(at, to);
  }
  return best;
}

/** Whether `b` goes on where `a` ends, at the same height, hardly bent. */
function straightOn(a: Wall, b: Wall): boolean {
  return (
    a.bx === b.ax &&
    a.bz === b.az &&
    a.top === b.top &&
    a.nx * b.nx + a.nz * b.nz > Math.cos((MAX_BEND_DEG * Math.PI) / 180)
  );
}

/** The walls of a volume as closed rings, in mesh order. */
function ringsOf(walls: readonly Wall[]): Wall[][] {
  const rings: Wall[][] = [];
  let open: Wall[] = [];
  for (const wall of walls) {
    const last = open.at(-1);
    if (last !== undefined && (last.bx !== wall.ax || last.bz !== wall.az)) {
      rings.push(open);
      open = [];
    }
    open.push(wall);
    if (wall.bx === open[0]?.ax && wall.bz === open[0].az) {
      rings.push(open);
      open = [];
    }
  }
  return open.length > 0 ? [...rings, open] : rings;
}

/** The walls of a volume cut into fronts: runs that hardly bend. */
function runsOf(walls: readonly Wall[]): Wall[][] {
  const runs: Wall[][] = [];
  for (const ring of ringsOf(walls)) {
    // FROM A REAL CORNER ON: where the mapper began to draw is no corner. A
    // round tower has none and is one front all around.
    const corner = ring.findIndex(
      (wall, i) => !straightOn(ring[(i || ring.length) - 1]!, wall),
    );
    const from = Math.max(0, corner);
    let run: Wall[] = [];
    for (const wall of [...ring.slice(from), ...ring.slice(0, from)]) {
      const last = run.at(-1);
      if (last === undefined || !straightOn(last, wall)) {
        run = [];
        runs.push(run);
      }
      run.push(wall);
    }
  }
  return runs;
}

/** One front solved into whole bays and floors, ready to pack. */
export interface SolvedFront {
  readonly bays: number;
  readonly bayM: number;
  /** Where the first bay starts, metres from the front's start. */
  readonly startM: number;
  readonly upperFloors: number;
  readonly floorM: number;
  readonly groundRatio: number;
  readonly widthShare: number;
  readonly heightShare: number;
  readonly sillShare: number;
}

/**
 * Fits a front type into a free stretch of wall, or undefined when no whole
 * window fits. `levels` is the tagged number of floors, when it is one that
 * `heightM` can hold.
 */
export function solveFront(
  choice: FrontChoice,
  free: Span,
  heightM: number,
  levels: number | undefined,
  onGround: boolean,
): SolvedFront | undefined {
  const usable = free[1] - free[0] - 2 * CORNER_MARGIN_M;
  // What a bay holds side by side, in window widths: the shader draws a pair
  // with a post of 0.3 widths between.
  const across = choice.pattern === FRONT_PATTERN.pair ? 2.3 : 1;
  if (usable < Math.min(choice.widthM * across, choice.bayM * 0.95)) {
    return undefined;
  }
  const bays = Math.min(255, Math.max(1, Math.round(usable / choice.bayM)));
  const bayM = usable / bays;
  const ratio = onGround ? choice.groundRatio : 1;
  const possible = levels !== undefined && holds(heightM, levels);
  const floors = Math.min(
    255,
    possible
      ? Math.max(1, Math.round(levels))
      : Math.max(1, Math.round(heightM / choice.floorM - ratio + 1)),
  );
  const floorM = heightM / (floors - 1 + ratio);
  // A LOW WALL KEEPS THE WINDOW'S SHAPE: a type meant for higher floors is
  // scaled down whole instead of losing its head to the eave.
  const scale = Math.min(1, floorM / choice.floorM);
  const sill = choice.sillM * scale;
  const height = Math.min(choice.heightM * scale, floorM - sill - 0.15);
  const width = Math.min(choice.widthM, (bayM * 0.95) / across);
  if (height < MIN_WINDOW_M || width < MIN_WINDOW_M) return undefined;
  return {
    bays,
    bayM,
    startM: free[0] + CORNER_MARGIN_M,
    upperFloors: floors - 1,
    floorM,
    groundRatio: ratio,
    widthShare: width / bayM,
    heightShare: height / floorM,
    sillShare: sill / floorM,
  };
}

/** Whether a height can hold that many floors, 2.2 to 7 m each. */
const holds = (heightM: number, levels: number): boolean =>
  heightM / levels >= 2.2 && heightM / levels <= 7;

/** A building's own facts, gathered over all of its volumes. */
interface Building {
  heightM: number;
  /** The tagged floors of the volume that has that height. */
  levels: number | undefined;
  areaM2: number;
}

function ringArea(ring: readonly { x: number; y: number }[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/** The tagged floors of one volume above its own base, when they are usable. */
function levelsOf(tags: OsmTags): number | undefined {
  const levels = Number.parseFloat(tags["building:levels"] ?? "");
  const from = Number.parseFloat(tags["building:min_level"] ?? "0");
  const own = levels - (Number.isFinite(from) ? from : 0);
  return Number.isFinite(own) && own >= 1 ? own : undefined;
}

/** What {@link wallFronts} asks of the caller. */
export interface WallFrontsInput {
  /** Every known volume: one that is not drawn still hides its neighbour. */
  readonly known: readonly BuildingVolume[];
  /** The volumes to give fronts to. */
  readonly drawn: readonly BuildingVolume[];
  readonly tagsByKey: ReadonlyMap<OsmFeatureKey, OsmTags>;
  readonly latitudeDeg: number;
}

/** A volume too slim for a room, such as a pillar mapped as a part. */
const isPillar = (volume: BuildingVolume): boolean =>
  ringArea(volume.footprint) < PILLAR_M2;

/** The building a volume belongs to: its outline's key, or its own. */
const rootOf = (volume: BuildingVolume): OsmFeatureKey =>
  volume.parentFeature ?? volume.feature;

/** Every building's own facts. */
function buildingsOf(
  known: readonly BuildingVolume[],
  tagsByKey: ReadonlyMap<OsmFeatureKey, OsmTags>,
): Map<string, Building> {
  const buildings = new Map<string, Building>();
  for (const volume of known) {
    const root = rootOf(volume);
    const own = buildings.get(root) ?? {
      heightM: 0,
      levels: undefined,
      areaM2: 0,
    };
    const { eaveHeightM } = volume.heights;
    if (eaveHeightM > own.heightM) {
      own.heightM = eaveHeightM;
      const levels = Number.parseFloat(
        tagsByKey.get(volume.feature)?.["building:levels"] ?? "",
      );
      own.levels = holds(eaveHeightM, levels) ? levels : undefined;
    }
    own.areaM2 = Math.max(own.areaM2, ringArea(volume.footprint));
    buildings.set(root, own);
  }
  return buildings;
}

/** The walls another building stands against, with the stretches it covers. */
function sharedWalls(walls: readonly Wall[]): Map<Wall, Span[]> {
  const grid = new WallGrid();
  for (const wall of walls) grid.add(wall);
  const shared = new Map<Wall, Span[]>();
  for (const wall of walls) {
    const spans = sharedSpans(wall, grid);
    if (spans.length > 0) shared.set(wall, spans);
  }
  return shared;
}

/** The packed fronts of every drawn volume that has windows. */
export function wallFronts(
  input: WallFrontsInput,
): Map<BuildingVolume, WallFronts> {
  const { known, drawn, tagsByKey, latitudeDeg } = input;
  const buildings = buildingsOf(known, tagsByKey);
  const wallsByVolume = new Map(
    known.map((volume) => [volume, wallsOf(volume, rootOf(volume))]),
  );
  const shared = sharedWalls([...wallsByVolume.values()].flat());
  const attached = new Set(
    [...shared.keys()].filter((w) => w.length > 3).map((w) => w.root),
  );
  const out = new Map<BuildingVolume, WallFronts>();
  for (const volume of drawn) {
    const root = rootOf(volume);
    const building = buildings.get(root);
    if (building === undefined || isPillar(volume)) continue;
    const tags = tagsByKey.get(volume.feature) ?? {};
    const choice = chooseFront({
      key: root,
      tags,
      outline: root === volume.feature ? undefined : tagsByKey.get(root),
      ...building,
      attached: attached.has(root),
      warm: Math.abs(latitudeDeg) < WARM_LATITUDE_DEG,
    });
    if (choice === undefined) continue;
    const fronts = packVolume(
      volume,
      wallsByVolume.get(volume) ?? [],
      shared,
      choice,
      levelsOf(tags),
    );
    if (fronts !== undefined) out.set(volume, fronts);
  }
  return out;
}

/** A run of walls with where each starts and what no neighbour covers. */
interface Front {
  readonly run: readonly Wall[];
  readonly starts: readonly number[];
  readonly free: Span;
}

const spanLength = ([from, to]: Span): number => to - from;

function measured(
  run: readonly Wall[],
  shared: ReadonlyMap<Wall, readonly Span[]>,
): Front {
  const starts: number[] = [];
  const spans: Span[] = [];
  let length = 0;
  for (const wall of run) {
    starts.push(length);
    for (const [from, to] of shared.get(wall) ?? []) {
      spans.push([from + length, to + length]);
    }
    length += wall.length;
  }
  return { run, starts, free: longestFree(length, spans) };
}

/** The packed fronts of one volume, or undefined when it has no window. */
function packVolume(
  volume: BuildingVolume,
  walls: readonly Wall[],
  shared: ReadonlyMap<Wall, readonly Span[]>,
  choice: FrontChoice,
  levels: number | undefined,
): WallFronts | undefined {
  const { eaveHeightM, minHeightM } = volume.heights;
  // FLOORS ARE COUNTED DOWN FROM THE EAVE. On a slope the walls run down to
  // the lowest ground, and the stretch below the highest is a base without
  // windows: a floor counted up from the lowest ground would be half buried
  // at the other end.
  const heightM = eaveHeightM - minHeightM;
  const onGround = minHeightM < 0.5;
  const bytes = new Uint8Array(
    (volume.mesh.positions.length / 3) * WALL_FRONT_BYTES,
  );
  const view = new DataView(bytes.buffer);
  let any = false;
  const fronts = runsOf(walls).map((run) => measured(run, shared));
  // THE DOOR is in the longest front that is free to stand at a street.
  const main = fronts.reduce<Front | undefined>(
    (best, f) =>
      best === undefined || spanLength(f.free) > spanLength(best.free)
        ? f
        : best,
    undefined,
  );
  const longest = main === undefined ? 0 : spanLength(main.free);
  const endBelowM =
    fronts.length > END_MAX_FRONTS
      ? 0
      : Math.min(END_MAX_M, longest * END_SHARE);
  for (const [index, front] of fronts.entries()) {
    const { run, starts } = front;
    const isEnd = spanLength(front.free) < endBelowM;
    if (isEnd && choice.bareEnds) continue;
    const solved = solveFront(choice, front.free, heightM, levels, onGround);
    if (solved === undefined) continue;
    any = true;
    const style = styleByte(choice, onGround, isEnd, front === main);
    const rand = Math.floor(unit(volume.feature, `front-${index}`) * 256);
    run.forEach((wall, k) => {
      const start = starts[k] ?? 0;
      const bay = (m: number): number => (m - solved.startM) / solved.bayM;
      const floor = (y: number): number =>
        solved.upperFloors - (wall.top - y) / solved.floorM;
      const base = volume.mesh.positions[wall.at * 3 + 1]!;
      const corners = [
        [bay(start), floor(base)],
        [bay(start + wall.length), floor(base)],
        [bay(start + wall.length), solved.upperFloors],
        [bay(start), solved.upperFloors],
      ] as const;
      corners.forEach(([s, t], c) => {
        const at = (wall.at + c) * WALL_FRONT_BYTES;
        view.setInt16(at, fixed(s), true);
        view.setInt16(at + 2, fixed(t), true);
        bytes.set(
          [
            solved.bays,
            solved.upperFloors,
            Math.min(255, Math.round(solved.groundRatio * GROUND_RATIO_STEPS)),
            style,
            toByte(solved.widthShare),
            toByte(solved.heightShare),
            toByte(solved.sillShare),
            rand,
          ],
          at + 4,
        );
      });
    });
  }
  return any ? bytes : undefined;
}

/** A vertex of a cut mesh, by the face of the whole mesh it lies on. */
export interface CutCorner {
  readonly at: readonly [number, number, number];
  /** The face's vertices in the whole mesh; one alone is that very vertex. */
  readonly face: readonly number[];
}

/**
 * The fronts of a mesh whose faces were cut (`doubled-faces.ts`): a new corner
 * takes its place in bays and floors from where it lies on its wall, so the
 * windows stay where they were on the whole one.
 */
export function cutFronts(
  fronts: WallFronts,
  positions: Float32Array,
  corners: readonly CutCorner[],
): WallFronts {
  const bytes = new Uint8Array(corners.length * WALL_FRONT_BYTES);
  const from = new DataView(fronts.buffer, fronts.byteOffset);
  const to = new DataView(bytes.buffer);
  corners.forEach(({ at: p, face }, i) => {
    const [a, b, c] = face;
    const own = a! * WALL_FRONT_BYTES;
    const at = i * WALL_FRONT_BYTES;
    bytes.set(fronts.subarray(own, own + WALL_FRONT_BYTES), at);
    // No bays: a smooth surface, or a vertex that was not cut.
    if (b === undefined || c === undefined || fronts[own + 4] === 0) return;
    const corner = (v: number, k: number): number => positions[3 * v + k]!;
    // `addWalls` writes a wall's first edge along its foot, the next one up.
    const dx = corner(b, 0) - corner(a!, 0);
    const dz = corner(b, 2) - corner(a!, 2);
    const along =
      ((p[0] - corner(a!, 0)) * dx + (p[2] - corner(a!, 2)) * dz) /
      (dx * dx + dz * dz);
    const up = (p[1] - corner(b, 1)) / (corner(c, 1) - corner(b, 1));
    for (const [byte, share, v, w] of [
      [0, along, a!, b],
      [2, up, b, c],
    ] as const) {
      const start = from.getInt16(v * WALL_FRONT_BYTES + byte, true);
      const end = from.getInt16(w * WALL_FRONT_BYTES + byte, true);
      to.setInt16(at + byte, Math.round(start + (end - start) * share), true);
    }
  });
  return bytes;
}

function styleByte(
  choice: FrontChoice,
  onGround: boolean,
  isEnd: boolean,
  isMain: boolean,
): number {
  const ground = onGround && !isEnd ? choice.ground : FRONT_GROUND.same;
  const door =
    onGround && isMain && ground === FRONT_GROUND.same && hasDoor(choice);
  return (
    choice.pattern |
    (door ? FRONT_DOOR : 0) |
    (ground << 4) |
    (choice.light << 6)
  );
}

/** Whether a front type shows a door of its own beside its windows. */
function hasDoor(choice: FrontChoice): boolean {
  return (
    choice.pattern === FRONT_PATTERN.single ||
    choice.pattern === FRONT_PATTERN.pair ||
    choice.pattern === FRONT_PATTERN.balcony
  );
}

const toByte = (share: number): number =>
  Math.max(0, Math.min(255, Math.round(share * 255)));

const fixed = (value: number): number =>
  Math.max(-32768, Math.min(32767, Math.round(value * FRONT_STEPS)));
