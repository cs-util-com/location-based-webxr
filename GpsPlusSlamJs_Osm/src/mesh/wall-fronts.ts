/**
 * The fronts of the buildings: which of their walls stand free, which look at
 * a street, how many floors they have and where a neighbour covers them.
 * Everything that stands on a wall (windows, doors, balconies) starts here.
 *
 * AFTER THE MESHERS, NOT IN THEM. Two meshers draw walls (`extrude.ts` and
 * `invented-roofs.ts`) through one function, `addWalls`, which writes a wall
 * as four vertices in a fixed order. This file finds those quads again in the
 * finished mesh, so neither mesher knows about fronts and a build without
 * them is byte for byte what it was.
 *
 * ONE FRONT PER STRAIGHT RUN. Mappers put corners on straight walls (a
 * neighbour's corner, a gate) and draw round towers as many short walls.
 * Neighbouring walls that turn by less than {@link MAX_BEND_DEG} are one
 * front, and those of them that lie in one plane are one piece of it.
 *
 * FLOOR BY FLOOR. A low neighbour hides the lower floors only, so what is free
 * is asked per floor (`freeOnFloor`).
 *
 * @see wall-fronts.ts.md
 */

import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTags,
} from "../model/osm-feature.js";
import type { BuildingVolume } from "./buildings.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { isPath, linesOf } from "./facing.js";
import { frontRegions } from "./front-regions.js";
import { chooseFront, type FrontChoice } from "./front-rules.js";
import { mixedUnit } from "./stable-jitter.js";

/** Walls bent less than this are one front: a round tower, a mapped kink. */
const MAX_BEND_DEG = 20;
/** Walls of a front this close to one plane are one piece, metres. */
const FLAT_M = 0.02;
/** A front of this many pieces that turns this far in all bends like a tower. */
const CURVED_PIECES = 4;
const CURVED_TURN_DEG = 35;
/** Two walls this close, facing each other, are a shared wall. */
const SHARED_GAP_M = 0.8;
/**
 * A neighbour hides a wall above its own roof too, as fire walls are blank,
 * unless this building is more than this many metres higher: a tower beside a
 * shop has windows above the shop.
 */
const FIRE_WALL_M = 12;
/** A volume with less ground than this has no room behind its walls. */
const PILLAR_M2 = 5;
/** Two walls are parallel when their normals' dot product is beyond this. */
const PARALLEL = 0.97;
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
/** A street is looked for this far in front of a wall, metres. */
const STREET_REACH_M = 30;
/** A front this much further from its street than the nearest is a back. */
const STREET_SLACK_M = 6;
/** What a footpath or a driveway counts as further away than a street. */
const SIDE_WAY_M = 9;
/** Two neighbours that touch along less than this stand alone, metres. */
const ATTACHED_M = 3;
/** Two walls with the same outside lie in one plane up to this, metres. */
const ONE_PLANE_M = 0.1;
const CELL_M = 6;
/** More cells than any build is wide, so a cell has one number. */
const CELLS_ACROSS = 1 << 20;

/** A stretch of a wall, metres from where the front starts. */
export type Span = readonly [from: number, to: number];

/** One flat piece of a front, in ENU metres; `a` is where it starts. */
export interface FrontPiece {
  readonly startM: number;
  readonly lengthM: number;
  readonly a: EnuPoint;
  readonly b: EnuPoint;
}

/**
 * One front of a volume: a run of walls between two corners, seen from
 * outside with its start at the left.
 */
export interface WallFront {
  readonly volume: BuildingVolume;
  /** The building's key: an outline's for all of its parts. */
  readonly building: OsmFeatureKey;
  readonly choice: FrontChoice;
  /** The front's place among its volume's, for a seed of its own. */
  readonly index: number;
  readonly pieces: readonly FrontPiece[];
  readonly lengthM: number;
  /** It bends like a round tower. */
  readonly curved: boolean;
  /** Unit vector out of the wall, of its longest piece. */
  readonly normal: EnuPoint;
  /**
   * The wall's top (the eave) and the foot of its lowest whole floor, metres
   * as in the mesh. On a slope the wall goes on below the foot.
   */
  readonly topM: number;
  readonly footM: number;
  /** It stands on the ground, not on another part or in the air. */
  readonly onGround: boolean;
  /** Tagged floors of this volume above its own foot, when usable. */
  readonly levels: number | undefined;
  /** It looks at the building's street. At least one front of each does. */
  readonly street: boolean;
  /** The longest of the fronts at the street: where a door belongs. */
  readonly main: boolean;
  /** A narrow end of a long building. */
  readonly end: boolean;
  /** What stands against it. */
  readonly covers: readonly Cover[];
}

/** A stretch of a front that something hides between two heights. */
export interface Cover {
  readonly from: number;
  readonly to: number;
  readonly lowM: number;
  readonly highM: number;
}

interface Wall {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly nx: number;
  readonly nz: number;
  readonly length: number;
  readonly base: number;
  readonly top: number;
  readonly root: string;
  /** The volume's own key, to tell equal walls apart. */
  readonly key: string;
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
      ax,
      az,
      bx,
      bz,
      nx: n[o]!,
      nz: n[o + 2]!,
      length: Math.hypot(bx - ax, bz - az),
      base,
      top: p[o + 7]!,
      root,
      key: volume.feature,
    });
    i += 4;
  }
  return walls;
}

/** All walls by map cell, to find what a wall touches. */
class WallGrid {
  private readonly cells = new Map<number, Wall[]>();
  private readonly cellsOf = new Map<Wall, readonly number[]>();
  /** The wall each was last found for, so that none is found twice. */
  private readonly foundFor = new Map<Wall, Wall>();

  add(wall: Wall): void {
    const cells = cellsAlong(wall);
    this.cellsOf.set(wall, cells);
    for (const key of cells) {
      const list = this.cells.get(key);
      if (list === undefined) this.cells.set(key, [wall]);
      else list.push(wall);
    }
  }

  /** The walls near `wall` along it, each once. */
  along(wall: Wall): Wall[] {
    const found: Wall[] = [];
    for (const key of this.cellsOf.get(wall) ?? []) {
      for (const other of this.cells.get(key)!) {
        const turn = wall.nx * other.nx + wall.nz * other.nz;
        if (Math.abs(turn) <= PARALLEL || other === wall) continue;
        if (this.foundFor.get(other) === wall) continue;
        this.foundFor.set(other, wall);
        found.push(other);
      }
    }
    return found;
  }
}

/**
 * The cells a wall runs through, widened by the shared gap. Cut into pieces
 * of a cell's length, so a long slanted wall does not claim its whole box.
 */
function cellsAlong(wall: Wall): number[] {
  const cells: number[] = [];
  const steps = Math.max(1, Math.ceil(wall.length / CELL_M));
  const dx = (wall.bx - wall.ax) / steps;
  const dz = (wall.bz - wall.az) / steps;
  for (let k = 0; k < steps; k++) {
    const x = wall.ax + k * dx;
    const z = wall.az + k * dz;
    const toX = cellOf(Math.max(x, x + dx) + SHARED_GAP_M);
    const toZ = cellOf(Math.max(z, z + dz) + SHARED_GAP_M);
    const fromZ = cellOf(Math.min(z, z + dz) - SHARED_GAP_M);
    for (let cx = cellOf(Math.min(x, x + dx) - SHARED_GAP_M); cx <= toX; cx++) {
      for (let cz = fromZ; cz <= toZ; cz++) {
        const key = cx * CELLS_ACROSS + cz;
        if (!cells.includes(key)) cells.push(key);
      }
    }
  }
  return cells;
}

const cellOf = (m: number): number => Math.floor(m / CELL_M);

/** How a wall lies to a parallel one: the stretch it takes, and how far before it. */
interface Beside {
  readonly from: number;
  readonly to: number;
  readonly nearM: number;
  readonly farM: number;
}

/** Undefined for one that is more than the shared gap before or behind. */
function beside(wall: Wall, other: Wall): Beside | undefined {
  const { ax, az, nx, nz, length } = wall;
  const p = (other.ax - ax) * nx + (other.az - az) * nz;
  const q = (other.bx - ax) * nx + (other.bz - az) * nz;
  const nearM = Math.min(p, q);
  const farM = Math.max(p, q);
  if (nearM > SHARED_GAP_M || farM < -SHARED_GAP_M) return undefined;
  const dx = (wall.bx - ax) / length;
  const dz = (wall.bz - az) / length;
  const a = (other.ax - ax) * dx + (other.az - az) * dz;
  const b = (other.bx - ax) * dx + (other.bz - az) * dz;
  const from = Math.max(0, Math.min(a, b));
  const to = Math.min(length, Math.max(a, b));
  return to - from < 0.3 ? undefined : { from, to, nearM, farM };
}

/** Of two walls in one plane the one without the windows: the lower, then the shorter. */
function yieldsTo(wall: Wall, other: Wall): boolean {
  for (const more of [other.top - wall.top, other.length - wall.length]) {
    if (Math.abs(more) > 0.01) return more > 0;
  }
  return other.key > wall.key;
}

/** What a wall with the same outside hides of `wall`: it lies before it, or in its plane. */
function coverInPlane(
  wall: Wall,
  other: Wall,
  { from, to, nearM, farM }: Beside,
): Cover | undefined {
  const isBefore = nearM >= ONE_PLANE_M;
  const isLevel = farM > -ONE_PLANE_M && yieldsTo(wall, other);
  if (!isBefore && !isLevel) return undefined;
  return { from, to, lowM: other.base, highM: other.top };
}

/** What a wall that faces `wall` hides of it. */
function coverAgainst(wall: Wall, other: Wall, { from, to }: Beside): Cover {
  const isOwn = other.root === wall.root;
  const isFireWall = !isOwn && wall.top - other.top <= FIRE_WALL_M;
  return {
    from,
    to,
    lowM: isOwn ? other.base : -Infinity,
    highM: isFireWall ? Infinity : other.top,
  };
}

/** What stands against `wall` or in its place: other buildings, parts of its own. */
function coversOf(wall: Wall, grid: WallGrid): Cover[] {
  const covers: Cover[] = [];
  for (const other of grid.along(wall)) {
    const how = beside(wall, other);
    if (how === undefined) continue;
    const isSame = wall.nx * other.nx + wall.nz * other.nz > 0;
    const cover = (isSame ? coverInPlane : coverAgainst)(wall, other, how);
    if (cover !== undefined) covers.push(cover);
  }
  return covers;
}

/** A hand's breadth of another roof in front of a floor hides no window. */
const hides = (cover: Cover, lowM: number, highM: number): boolean =>
  cover.highM > lowM + 0.5 && cover.lowM < highM - 0.5;

/**
 * The longest stretch of a front that nothing covers between two heights. The
 * covers are in order of `from` (`runOf`).
 */
export function freeOnFloor(
  front: Pick<WallFront, "lengthM" | "covers">,
  lowM: number,
  highM: number,
): Span {
  let from = 0;
  let to = 0;
  let at = 0;
  for (const cover of front.covers) {
    if (!hides(cover, lowM, highM)) continue;
    if (cover.from - at > to - from) {
      from = at;
      to = cover.from;
    }
    at = Math.max(at, cover.to);
  }
  return front.lengthM - at > to - from ? [at, front.lengthM] : [from, to];
}

/** Whether the same covers hide two floors, so that one answer does for both. */
export const isHiddenAlike = (
  covers: readonly Cover[],
  a: { readonly lowM: number; readonly highM: number },
  b: { readonly lowM: number; readonly highM: number },
): boolean =>
  covers.every((c) => hides(c, a.lowM, a.highM) === hides(c, b.lowM, b.highM));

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

/** Whether a height can hold that many floors, 2.2 to 7 m each. */
export const holdsFloors = (heightM: number, levels: number): boolean =>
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
  /** Every feature of the build: the buildings' tags, and the streets. */
  readonly features: readonly OsmFeature[];
  readonly frame: EnuFrame;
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
      own.levels = holdsFloors(eaveHeightM, levels) ? levels : undefined;
    }
    own.areaM2 = Math.max(own.areaM2, ringArea(volume.footprint));
    buildings.set(root, own);
  }
  return buildings;
}

/** A run of walls with its pieces, before anything is known of its building. */
interface Run {
  readonly walls: readonly Wall[];
  readonly pieces: readonly FrontPiece[];
  readonly lengthM: number;
  readonly covers: readonly Cover[];
  readonly curved: boolean;
  readonly normal: EnuPoint;
  /** The middle of its longest piece, where its street is looked for. */
  readonly middle: EnuPoint;
}

/** How far the corners between two walls of a run lie off the line over them. */
function offLine(from: Wall, to: Wall, between: readonly Wall[]): number {
  const dx = to.bx - from.ax;
  const dz = to.bz - from.az;
  const length = Math.hypot(dx, dz);
  return Math.max(
    0,
    ...between.map(
      ({ bx, bz }) =>
        Math.abs((bx - from.ax) * dz - (bz - from.az) * dx) / length,
    ),
  );
}

/** The flat pieces of a run: as many walls in each as one plane holds. */
function piecesOf(walls: readonly Wall[]): FrontPiece[] {
  const pieces: FrontPiece[] = [];
  let first = 0;
  let startM = 0;
  while (first < walls.length) {
    let last = first;
    while (
      last + 1 < walls.length &&
      offLine(walls[first]!, walls[last + 1]!, walls.slice(first, last + 1)) <=
        FLAT_M
    ) {
      last += 1;
    }
    const [from, to] = [walls[first]!, walls[last]!];
    const lengthM = Math.hypot(to.bx - from.ax, to.bz - from.az);
    pieces.push({
      startM,
      lengthM,
      a: { x: from.ax, y: -from.az },
      b: { x: to.bx, y: -to.bz },
    });
    startM += lengthM;
    first = last + 1;
  }
  return pieces;
}

function runOf(
  walls: readonly Wall[],
  covers: ReadonlyMap<Wall, readonly Cover[]>,
): Run {
  const pieces = piecesOf(walls);
  const own: Cover[] = [];
  let at = 0;
  for (const wall of walls) {
    for (const cover of covers.get(wall) ?? []) {
      own.push({ ...cover, from: cover.from + at, to: cover.to + at });
    }
    at += wall.length;
  }
  own.sort((p, q) => p.from - q.from);
  const longest = pieces.reduce((a, b) => (b.lengthM > a.lengthM ? b : a));
  const { a, b, lengthM } = longest;
  const turns = (walls.length > 1 ? walls.slice(1) : []).map((wall, i) =>
    Math.acos(Math.min(1, walls[i]!.nx * wall.nx + walls[i]!.nz * wall.nz)),
  );
  const turn = (turns.reduce((sum, t) => sum + t, 0) * 180) / Math.PI;
  return {
    walls,
    pieces,
    lengthM: at,
    covers: own,
    curved: pieces.length >= CURVED_PIECES && turn >= CURVED_TURN_DEG,
    normal: { x: (b.y - a.y) / lengthM, y: -(b.x - a.x) / lengthM },
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  };
}

const isMinor = (feature: OsmFeature): boolean =>
  /^(service|footway|path|steps|cycleway|track|corridor)$/.test(
    feature.tags["highway"] ?? "",
  );

/** The side of a raster cell, metres: about half a street. */
const STREET_CELL_M = 4;
const streetCell = (x: number, y: number): number =>
  Math.floor(x / STREET_CELL_M) * CELLS_ACROSS + Math.floor(y / STREET_CELL_M);

/**
 * The cells the roads run through: true for a street, false for a side way.
 *
 * A RASTER, NOT THE LINES. A dense cell has 50,000 fronts that each ask for
 * the road ahead, and a street is wider than a cell: looking up a few cells is
 * ten times faster than measuring to every segment and says the same.
 */
function streetRaster(
  features: readonly OsmFeature[],
  frame: EnuFrame,
): Map<number, boolean> {
  const cells = new Map<number, boolean>();
  const draw = (isIt: (f: OsmFeature) => boolean, isStreet: boolean): void => {
    for (const line of linesOf(features, (f) => isPath(f) && isIt(f), frame)) {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!];
        const steps = Math.ceil(
          Math.hypot(b.x - a.x, b.y - a.y) / (STREET_CELL_M * 0.75),
        );
        for (let k = 0; k <= steps; k++) {
          const t = steps === 0 ? 0 : k / steps;
          cells.set(
            streetCell(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t),
            isStreet,
          );
        }
      }
    }
  };
  // STREETS LAST: where a path crosses one, the cell is the street's.
  draw(isMinor, false);
  draw((f) => !isMinor(f), true);
  return cells;
}

/** How far a run's street is ahead of it, metres; Infinity where none is. */
function streetAhead(run: Run, cells: ReadonlyMap<number, boolean>): number {
  const { middle, normal } = run;
  let best = Infinity;
  for (let d = 1; d <= STREET_REACH_M && d < best; d += STREET_CELL_M * 0.75) {
    for (let side = -1; side <= 1; side++) {
      const found = cells.get(
        streetCell(
          middle.x + normal.x * d - normal.y * side * STREET_CELL_M,
          middle.y + normal.y * d + normal.x * side * STREET_CELL_M,
        ),
      );
      if (found === undefined) continue;
      best = Math.min(best, found ? d : d + SIDE_WAY_M);
    }
  }
  return best;
}

/** The longest free stretch of a run at half its height. */
const freeM = (run: Run): number => {
  const { base, top } = run.walls[0]!;
  const [from, to] = freeOnFloor(run, (base + top) / 2, (base + top) / 2 + 2);
  return to - from;
};

/** What hides each wall, and the buildings that touch another one. */
function allCovers(walls: readonly Wall[]): {
  readonly covers: ReadonlyMap<Wall, readonly Cover[]>;
  readonly attached: ReadonlySet<string>;
} {
  const grid = new WallGrid();
  for (const wall of walls) grid.add(wall);
  const covers = new Map<Wall, Cover[]>();
  const attached = new Set<string>();
  for (const wall of walls) {
    const own = coversOf(wall, grid);
    if (own.length === 0) continue;
    covers.set(wall, own);
    const isShared = own.some((c) => c.lowM === -Infinity);
    if (isShared && wall.length > ATTACHED_M) attached.add(wall.root);
  }
  return { covers, attached };
}

/** Every front of the drawn volumes whose building shows one. */
export function wallFronts(input: WallFrontsInput): WallFront[] {
  const { known, drawn, features, frame } = input;
  const tagsByKey = new Map(features.map((f) => [featureKey(f), f.tags]));
  const buildings = buildingsOf(known, tagsByKey);
  const wallsByVolume = new Map(
    known.map((volume) => [volume, wallsOf(volume, rootOf(volume))]),
  );
  const { covers, attached } = allCovers([...wallsByVolume.values()].flat());
  const regionAt = frontRegions();
  const shown = drawn.flatMap((volume) => {
    if (isPillar(volume)) return [];
    const runs = runsOf(wallsByVolume.get(volume) ?? []).map((walls) =>
      runOf(walls, covers),
    );
    const building = buildings.get(rootOf(volume));
    if (runs.length === 0 || building === undefined) return [];
    const root = rootOf(volume);
    const tags = tagsByKey.get(volume.feature) ?? {};
    const choice = chooseFront({
      key: root,
      tags,
      outline: root === volume.feature ? undefined : tagsByKey.get(root),
      ...building,
      attached: attached.has(root),
      curved: runs.some((run) => run.curved && run.lengthM > curvedFrom(runs)),
      region: regionAt(
        frame.toLatLng(volume.footprint[0]!),
        mixedUnit(root, "front-region"),
      ),
    });
    return choice === undefined ? [] : [{ volume, root, tags, choice, runs }];
  });
  const streets = streetRaster(features, frame);
  const away = new Map(
    shown.flatMap(({ runs }) =>
      runs.map((run) => [run, streetAhead(run, streets)] as const),
    ),
  );
  const nearestOf = new Map<string, number>();
  for (const { root, runs } of shown) {
    for (const run of runs) {
      if (freeM(run) < 2) continue;
      const d = away.get(run)!;
      nearestOf.set(root, Math.min(d, nearestOf.get(root) ?? Infinity));
    }
  }
  return shown.flatMap(({ volume, root, tags, choice, runs }) => {
    const nearest = nearestOf.get(root) ?? Infinity;
    const free = new Map(runs.map((run) => [run, freeM(run)]));
    const longest = Math.max(...free.values());
    const atStreet = (run: Run): boolean =>
      nearest === Infinity
        ? free.get(run) === longest
        : away.get(run)! <= nearest + STREET_SLACK_M;
    const main = runs
      .filter(atStreet)
      .reduce<Run | undefined>(
        (best, run) =>
          best === undefined || free.get(run)! > free.get(best)! ? run : best,
        undefined,
      );
    const endBelowM =
      runs.length > END_MAX_FRONTS
        ? 0
        : Math.min(END_MAX_M, longest * END_SHARE);
    const { eaveHeightM, minHeightM } = volume.heights;
    return runs.map((run, index): WallFront => {
      const { top } = run.walls[0]!;
      return {
        volume,
        building: root,
        choice,
        index,
        pieces: run.pieces,
        lengthM: run.lengthM,
        curved: run.curved,
        normal: run.normal,
        topM: top,
        footM: top - (eaveHeightM - minHeightM),
        onGround: minHeightM < 0.5,
        levels: levelsOf(tags),
        street: atStreet(run),
        main: run === main,
        // A narrow house in a row has its one front there: no end.
        end: free.get(run)! < endBelowM && run !== main,
        covers: run.covers,
      };
    });
  });
}

/** A bend counts for a building that it takes a third of. */
const curvedFrom = (runs: readonly Run[]): number =>
  runs.reduce((sum, { lengthM }) => sum + lengthM, 0) / 3;
