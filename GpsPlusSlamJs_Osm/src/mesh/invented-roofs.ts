/**
 * Invented roofs for the buildings the map says nothing about: the plan per
 * building (`planInventedRoofs`) and its mesh (`inventedRoofMesh`).
 *
 * The decisions are `roofscape-rules.ts`'s; this file runs them over a whole
 * set of footprints (the neighbourhood prior and the shared walls need the
 * neighbours) and turns each answer into a roof. Two kinds of plan:
 *
 * - `"roof"`: a skeleton roof standing on the eave ring, past the walls by the
 *   overhang except on gables and shared walls, gables on chosen wing ends,
 *   its slope flattened before it rises more than `maxRiseM`, and cut flat
 *   above that on a deep building.
 * - `"lid"`: walls and a flat lid, for a building refused a roof (by class,
 *   size or neighbourhood) or one no sound skeleton fits; its height is the
 *   rules' refused height.
 *
 * THE SAME ROOF IN EVERY FRAME. Each building is planned in its own
 * coordinates: metres from its first corner, east-west measured at its own
 * latitude (given the caller's frame), rounded to a tenth of a millimetre.
 * Those numbers depend on the ground alone, so a frame anchored anywhere
 * gives the same decisions, heights and mesh; the plan's `place` puts it back
 * into the caller's frame. Planned in frame coordinates, a roof hinged on
 * rounding: a skeleton event or an eave's soundness flipped when the origin
 * moved by a centimetre, ten of Meggen's buildings among them.
 *
 * ONE PLANNER FOR DRAWING AND NAVIGATION. `buildBuildings` draws these plans
 * and the obstacle index takes its heights from the same plans
 * (`inventedRoofTotals`), so an agent never walks through a roof the screen
 * draws or stops at one it does not.
 *
 * @see invented-roofs.ts.md
 */

import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import type { OsmFeatureKey, OsmTags } from "../model/osm-feature.js";
import { parseLengthMetres } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { isCounterClockwise, signedArea2 } from "./enu.js";
import type { ExtrudedBuilding } from "./extrude.js";
import { MeshBuilder } from "./mesh-data.js";
import type { SkeletonRoof } from "./roof-skeleton.js";
import { runSteps, type Steps } from "./steps.js";
import { SkeletonFailure, skeletonRoof, wingEnds } from "./roof-skeleton.js";
import {
  chooseGableEnds,
  inventedEaveHeightM,
  inventedRoofRefusal,
  isSacred,
  keepReason,
  neighbourhoodPriors,
  offsetRing,
  ROOFSCAPE_DEFAULTS,
  refusedHeightM,
  roofFloorsRiseM,
  sharedWalls,
  simplifyRing,
} from "./roofscape-rules.js";
import type {
  NeighbourhoodPriors,
  OwnedSegment,
  PriorEntry,
  RoofscapeParams,
} from "./roofscape-rules.js";
import type { SkeletonMesh } from "./skeleton-mesh.js";
import { skeletonMesh } from "./skeleton-mesh.js";
import { mixedUnit } from "./stable-jitter.js";
import { dropClosingPoint } from "./triangulate.js";
import { addWalls } from "./walls.js";

/** One building or part as the planner sees it, in ENU metres. */
export interface InventedFootprint {
  readonly key: OsmFeatureKey;
  readonly tags: OsmTags;
  /** A point inside the footprint: its place in the neighbourhood. */
  readonly at: EnuPoint;
  /** Every polygon, outer ring first, then holes; either winding. */
  readonly polygons: readonly (readonly (readonly EnuPoint[])[])[];
  /** For a part: the outline it was assigned to. */
  readonly outlineKey?: OsmFeatureKey;
  /**
   * For an outline: whether any `building:part` was assigned to it, or it is
   * not drawn because what stands inside it fills it. Such an outline is kept.
   */
  readonly hasParts: boolean;
}

/** A building refused a roof, or one no sound roof fits: a flat lid. */
interface InventedLid {
  readonly kind: "lid";
  /** Why: a refusal of `inventedRoofRefusal`, or "no sound roof". */
  readonly why: string;
  /** Walls and lid, metres above the building's base. */
  readonly heightM: number;
}

/**
 * Where a plan's own coordinates lie in the caller's frame: its point `p` is
 * `(p.x * xScale + x, p.y * yScale + y)` there.
 */
interface PlanPlace {
  readonly x: number;
  readonly y: number;
  readonly xScale: number;
  readonly yScale: number;
}

/**
 * A building with an invented roof. Its rings and roof are in the building's
 * own coordinates (see the file header); `place` maps them into the frame.
 */
export interface InventedRoof {
  readonly kind: "roof";
  readonly place: PlanPlace;
  /** "gable", "shared" (vertical on shared walls only), "hip" or "cut". */
  readonly style: "gable" | "shared" | "hip" | "cut";
  /** The walls: simplified, outer counter-clockwise, holes clockwise. */
  readonly rings: readonly (readonly EnuPoint[])[];
  /** The rings the roof stands on, corner for corner `rings` or past them. */
  readonly roofRings: readonly (readonly EnuPoint[])[];
  readonly roof: SkeletonRoof;
  /** Rise over run of every slope. */
  readonly tan: number;
  /** Wall height above the base, metres. */
  readonly eaveM: number;
  /** The ridge (or the cut top) above the base, metres. */
  readonly totalM: number;
}

export type InventedPlan = InventedLid | InventedRoof;

/** The building's top above its base, as the obstacle index needs it. */
export function inventedTotalM(plan: InventedPlan): number {
  return plan.kind === "lid" ? plan.heightM : plan.totalM;
}

/**
 * The plans for every footprint that takes an invented roof or lid, by key.
 *
 * Only an outline with ONE polygon is planned: a multipolygon building keeps
 * the library's volume (its wings would each need a plan and a shared
 * height). Every footprint, planned or not, counts as a neighbour: its tags
 * vote in the prior and its walls can be shared.
 */
export function planInventedRoofs(
  footprints: readonly InventedFootprint[],
  options: PlanOptions = {},
): Map<OsmFeatureKey, InventedPlan> {
  return runSteps(planInventedRoofsSteps(footprints, options));
}

/** The same in steps, one per footprint. */
export function* planInventedRoofsSteps(
  footprints: readonly InventedFootprint[],
  options: PlanOptions = {},
): Steps<Map<OsmFeatureKey, InventedPlan>> {
  const params = options.params ?? ROOFSCAPE_DEFAULTS;
  const locals = footprints.map((f) => localOf(f, options.frame));
  const entries: PriorEntry[] = footprints.map((f, i) => ({
    key: f.key,
    tags: f.tags,
    at: f.at,
    xScale: locals[i]?.kEast ?? 1,
    yScale: locals[i]?.kNorth ?? 1,
    ...(f.outlineKey === undefined ? {} : { outlineKey: f.outlineKey }),
  }));
  const priors = neighbourhoodPriors(entries, params);
  const walls = new SegmentGrid(footprints);
  const plans = new Map<OsmFeatureKey, InventedPlan>();
  for (const [i, footprint] of footprints.entries()) {
    yield;
    const plan = isolatedPlan(
      (noteDefect) =>
        planOne(footprint, locals[i] ?? IDENTITY, priors, walls, {
          params,
          noteDefect,
        }),
      options.onDefect === undefined
        ? undefined
        : (error) => options.onDefect?.(error, footprint.key),
    );
    if (plan !== undefined) plans.set(footprint.key, plan);
  }
  return plans;
}

/**
 * ONE HOUSE NEVER BREAKS THE PLAN. A throw while planning one footprint (a
 * defect, not a refused ring: those are answered inside `planOne`) leaves it
 * without a plan, so it is drawn as its plain volume and the obstacle index
 * takes its tagged height, the same answer in both. The planner runs before
 * `buildBuildings` isolates each building and inside the obstacle index,
 * which isolates nothing, so without this one house failed both.
 *
 * Not silent: the house's first defect, here or in a mesh check that
 * swallowed it (`meshCloses`), goes to `onDefect`, once per house.
 */
function isolatedPlan(
  plan: (noteDefect: (error: unknown) => void) => InventedPlan | undefined,
  onDefect: ((error: unknown) => void) | undefined,
): InventedPlan | undefined {
  const defects: unknown[] = [];
  const noteDefect = (error: unknown): void => {
    defects.push(error);
  };
  try {
    return plan(noteDefect);
  } catch (error) {
    noteDefect(error);
    return undefined;
  } finally {
    if (defects.length > 0) onDefect?.(defects[0]);
  }
}

/** What every step of one footprint's plan reads. */
interface PlanRun {
  readonly params: RoofscapeParams;
  /** Hears of a defect the plan survived (see `isolatedPlan`). */
  readonly noteDefect: (error: unknown) => void;
}

/** How `planInventedRoofs` runs. */
export interface PlanOptions {
  /**
   * The frame the footprints are in. With it, lengths are measured in metres
   * at each building's own latitude, so the plans do not depend on where the
   * frame is anchored. Without it, they still do not depend on a translation
   * of the input (right for coordinates already in true metres).
   */
  readonly frame?: EnuFrame;
  readonly params?: RoofscapeParams;
  /**
   * Hears, once per footprint, of a defect its plan survived (with the
   * footprint's key): any throw that is not a refused ring, while planning
   * it or checking its mesh. That footprint then has another roof, a lid or
   * no plan. Absent: silently.
   */
  readonly onDefect?: (error: unknown, key: OsmFeatureKey) => void;
}

/** A tenth of a millimetre: a building's own coordinates are rounded to it. */
const LOCAL_QUANTUM_M = 1e-4;
/** A latitude is rounded to this before its metres per degree scale a building. */
const LAT_QUANTUM_DEG = 1e-6;

/**
 * A building's own coordinates: `own = ((p.x - ox) * kEast, (p.y - oy) *
 * kNorth)`, rounded, with `(ox, oy)` its first corner and `kEast`, `kNorth`
 * true metres per frame metre at its latitude. The northern one is within
 * 1e-5 of 1 for a frame 5 km away, and still decides a borderline roof.
 */
interface Local {
  readonly ox: number;
  readonly oy: number;
  readonly kEast: number;
  readonly kNorth: number;
}

const IDENTITY: Local = { ox: 0, oy: 0, kEast: 1, kNorth: 1 };

function localOf(footprint: InventedFootprint, frame?: EnuFrame): Local {
  const o = footprint.polygons[0]?.[0]?.[0];
  if (o === undefined || !Number.isFinite(o.x) || !Number.isFinite(o.y)) {
    return IDENTITY;
  }
  const unscaled: Local = { ...IDENTITY, ox: o.x, oy: o.y };
  if (frame === undefined) return unscaled;
  const lat =
    Math.round(frame.toLatLng(o).lat / LAT_QUANTUM_DEG) * LAT_QUANTUM_DEG;
  const here = metresPerDegreeAt(lat);
  const there = metresPerDegreeAt(frame.origin.lat);
  const kEast = here.east / there.east;
  const kNorth = here.north / there.north;
  return kEast > 0 && Number.isFinite(kEast) && Number.isFinite(kNorth)
    ? { ...unscaled, kEast, kNorth }
    : unscaled;
}

const quantised = (v: number): number =>
  Math.round(v / LOCAL_QUANTUM_M) * LOCAL_QUANTUM_M;

function toLocal(p: EnuPoint, local: Local): EnuPoint {
  return {
    x: quantised((p.x - local.ox) * local.kEast),
    y: quantised((p.y - local.oy) * local.kNorth),
  };
}

function placeOf(local: Local): PlanPlace {
  return {
    x: local.ox,
    y: local.oy,
    xScale: 1 / local.kEast,
    yScale: 1 / local.kNorth,
  };
}

/** A ring of a plan, in the caller's frame. */
function placedRing(ring: readonly EnuPoint[], place: PlanPlace): EnuPoint[] {
  return ring.map((p) => ({
    x: p.x * place.xScale + place.x,
    y: p.y * place.yScale + place.y,
  }));
}

/**
 * Whether the footprint is asked about a roof, and as what; `undefined` when it
 * keeps the library's volume. A TALL HOUSE ON EVIDENCE ONLY: a block of five to
 * nine floors is as often flat as not, so it takes a roof only where the mapped
 * roofs say so, or its own tag.
 */
function askedHeight(
  { key, tags, hasParts }: InventedFootprint,
  priors: NeighbourhoodPriors,
  params: RoofscapeParams,
): "low" | "tall" | undefined {
  const keptAbove = (heightLimitM: number) =>
    keepReason(tags, { hasParts, belowSurface: false, heightLimitM });
  const reason = keptAbove(params.heightLimitM);
  if (reason === undefined) return "low";
  if (reason !== "tall") return undefined;
  // THE TAG IS EVIDENCE ENOUGH, however high the house.
  if (roofFloorsRiseM(tags) !== undefined) return "tall";
  return keptAbove(params.tallLimitM) === undefined &&
    priors.roofsArePitched(key)
    ? "tall"
    : undefined;
}

function planOne(
  footprint: InventedFootprint,
  local: Local,
  priors: NeighbourhoodPriors,
  walls: SegmentGrid,
  run: PlanRun,
): InventedPlan | undefined {
  const { params } = run;
  const { key, tags } = footprint;
  if (footprint.outlineKey !== undefined || footprint.polygons.length !== 1) {
    return undefined;
  }
  const polygons = footprint.polygons.map((rings) =>
    rings.map((ring) => ring.map((p) => toLocal(p, local))),
  );
  const height = askedHeight(footprint, priors, params);
  if (height === undefined) return undefined;
  const given = polygons[0] ?? [];
  const area = Math.abs(signedArea2(dropClosingPoint(given[0] ?? []))) / 2;
  if (!(area > 0)) return undefined;
  const tall = height === "tall";
  // The evidence has spoken for a tall one; its own 200 m may hold too little.
  const prior = tall ? undefined : priors.get(key);
  const why = inventedRoofRefusal(tags, area, prior, params);
  if (why !== undefined) {
    return {
      kind: "lid",
      why,
      heightM: refusedHeightM(tags, area, key, prior, params),
    };
  }
  return roofFor({ ...footprint, polygons }, local, area, walls, run);
}

/**
 * The roof of a building granted one, or a lid when no sound roof fits.
 * `footprint` is in the building's own coordinates; the neighbours' walls are
 * found in the frame and brought into them.
 */
function roofFor(
  footprint: InventedFootprint,
  local: Local,
  area: number,
  walls: SegmentGrid,
  run: PlanRun,
): InventedPlan | undefined {
  const { key, tags } = footprint;
  const params = roofParams(tags, run.params);
  const rings = orientedRings(
    footprint.polygons[0] ?? [],
    params.simplifyToleranceM,
  );
  if (rings === undefined) return undefined;
  const outer = rings[0] as EnuPoint[];
  const place = placeOf(local);
  const near = walls
    .near(placedRing(outer, place))
    .map((s) => ({ ...s, a: toLocal(s.a, local), b: toLocal(s.b, local) }));
  const shared = sharedWalls(outer, key, near, params);
  const best = bestRoof(rings, shared, houseOf(tags, key, params), {
    ...run,
    params,
  });
  const eave = inventedEaveHeightM(tags, area, key);
  if (best === undefined) {
    return { kind: "lid", why: "no sound roof", heightM: eave };
  }
  const rise = best.roof.ridgeT * best.tan;
  // A stated height is the whole building: the roof fits inside it.
  const stated = parseLengthMetres(tags["height"]);
  const eaveM =
    stated !== undefined && stated > 0 ? Math.max(2, stated - rise) : eave;
  return {
    kind: "roof",
    place,
    rings,
    ...best,
    eaveM,
    totalM: eaveM + rise,
  };
}

/**
 * The parameters for one roof: with a known height it rises to that and not to
 * `maxRiseM`, at most half of a stated height.
 */
function roofParams(tags: OsmTags, params: RoofscapeParams): RoofscapeParams {
  const known = roofFloorsRiseM(tags);
  if (known === undefined) return params;
  const stated = parseLengthMetres(tags["height"]) ?? 0;
  return {
    ...params,
    maxRiseM: stated > 0 ? Math.min(known, stated / 2) : known,
  };
}

/**
 * The seeded slope and gable wish of one house; a sacred building's are fixed,
 * and floors in the roof make it as steep as they need, up to a church's.
 */
function houseOf(
  tags: OsmTags,
  key: string,
  params: RoofscapeParams,
): { readonly wantsGable: boolean; readonly tan: number } {
  if (isSacred(tags)) return { wantsGable: true, tan: params.sacredTan };
  return {
    wantsGable: mixedUnit(key, "roofscape-gable") < params.gableShare,
    tan:
      roofFloorsRiseM(tags) === undefined
        ? params.tanMin +
          mixedUnit(key, "roofscape-pitch") * (params.tanMax - params.tanMin)
        : params.sacredTan,
  };
}

/**
 * The rings without a closing point, simplified, outer counter-clockwise and
 * holes clockwise (the side `offsetRing` moves a wall to is then always away
 * from the building). Undefined when a ring keeps fewer than three corners.
 */
function orientedRings(
  rings: readonly (readonly EnuPoint[])[],
  toleranceM: number,
): EnuPoint[][] | undefined {
  const out: EnuPoint[][] = [];
  for (const [r, ring] of rings.entries()) {
    const simple = simplifyRing(dropClosingPoint(ring), toleranceM);
    if (simple.length < 3) return undefined;
    out.push(
      isCounterClockwise(simple) === (r === 0) ? simple : simple.reverse(),
    );
  }
  return out;
}

interface BestRoof {
  readonly style: InventedRoof["style"];
  readonly roofRings: readonly (readonly EnuPoint[])[];
  readonly roof: SkeletonRoof;
  readonly tan: number;
}

type Rings = readonly (readonly EnuPoint[])[];

/** The outer walls standing vertical, and the style that makes. */
interface VerticalWalls {
  readonly zero: ReadonlySet<number>;
  readonly style: InventedRoof["style"];
}

/**
 * One skeleton run with the outer walls in `zero` vertical, or undefined:
 * a refused ring (`SkeletonFailure`) means "not this run", and the next
 * one, or a lid, follows. Any other error is a defect and propagates.
 */
function runSkeleton(
  over: Rings,
  zero: ReadonlySet<number>,
  maxT?: number,
): SkeletonRoof | undefined {
  try {
    const roof = skeletonRoof(over, {
      weights: over.map((ring, r) =>
        ring.map((_, i) => (r === 0 && zero.has(i) ? 0 : 1)),
      ),
      ...(maxT === undefined ? {} : { maxT }),
    });
    return roof.ridgeT > 0 ? roof : undefined;
  } catch (error) {
    if (error instanceof SkeletonFailure) return undefined;
    throw error;
  }
}

/**
 * The most house-like roof the footprint takes: vertical on shared walls
 * (else none), gables on chosen wing ends when the house wants them and the
 * run stays sound, all on the eave ring (else on the walls). The slope
 * flattens until the rise is at most `maxRiseM`; below `tanFloor` the roof is
 * cut flat at `maxRiseM` instead. Undefined when no run is sound.
 */
function bestRoof(
  rings: Rings,
  shared: readonly boolean[],
  house: { readonly wantsGable: boolean; readonly tan: number },
  run: PlanRun,
): BestRoof | undefined {
  const { params } = run;
  const sharedSet = new Set<number>();
  shared.forEach((is, i) => {
    if (is) sharedSet.add(i);
  });
  // The gabled walls first when the house has them, the plain ones after:
  // a gabled roof whose mesh would not close becomes a hipped one, not a lid.
  for (const walls of verticalWalls(rings, shared, sharedSet, house, params)) {
    const fit = (over: Rings) =>
      fitRoof(over, walls, sharedSet, house.tan, run);
    const eaved = eaveRings(rings, walls.zero, params.overhangM);
    const best = (eaved === undefined ? undefined : fit(eaved)) ?? fit(rings);
    if (best !== undefined) return best;
  }
  return undefined;
}

/**
 * Which outer walls stand vertical, best first: the shared ones if a run
 * with them is sound (else none), and before them, if the house wants
 * gables, the same plus the chosen gable ends. Empty when no run at all is
 * sound. WHETHER THE GABLED ONE IS SOUND `fitRoof` finds out: a run is dear,
 * and nearly all are.
 */
function verticalWalls(
  rings: Rings,
  shared: readonly boolean[],
  sharedSet: ReadonlySet<number>,
  house: { readonly wantsGable: boolean },
  params: RoofscapeParams,
): VerticalWalls[] {
  let zero: ReadonlySet<number> = sharedSet;
  let roof = runSkeleton(rings, zero);
  if (roof === undefined && zero.size > 0) {
    zero = new Set();
    roof = runSkeleton(rings, zero);
  }
  if (roof === undefined) return [];
  const plain: VerticalWalls = {
    zero,
    style: zero.size > 0 ? "shared" : "hip",
  };
  if (!house.wantsGable) return [plain];
  const ends = chooseGableEnds(wingEnds(roof), rings[0] ?? [], shared, params);
  if (ends.size === 0) return [plain];
  const withEnds = new Set([...zero, ...ends]);
  return [{ zero: withEnds, style: "gable" }, plain];
}

/**
 * True when the roof's mesh closes (`skeletonMesh`'s check) at `tan`. The
 * planner grants no roof that would fail it at mesh time: that building
 * would be drawn as something other than its plan, and the obstacle index,
 * which reads the plan, would disagree with the screen. ANY throw counts as
 * "does not close", a defect as much as an open mesh: the next roof, or a
 * lid, follows for this house alone.
 *
 * Checked at an eave of 0 m, where the planner does not know the ground. The
 * mesh it checked is kept (`closedMeshes`) and `inventedRoofMesh` draws that
 * very mesh lifted to the real eave, so what is drawn is what was checked
 * and a granted roof is stitched once in the city build, not twice.
 */
function meshCloses(
  roof: SkeletonRoof,
  tan: number,
  noteDefect: (error: unknown) => void,
): boolean {
  try {
    const mesh = skeletonMesh(roof, { eaveM: 0, slope: tan });
    closedMeshes.set(roof, { tan, mesh });
    return true;
  } catch (error) {
    if (!(error instanceof SkeletonFailure)) noteDefect(error);
    return false;
  }
}

/**
 * The eave-0 mesh of every roof `meshCloses` passed, with the slope it was
 * checked at. Weak, so a plan dropped takes its mesh with it. Kept after
 * `roofMeshAt` reads it, so a second build from the same plan draws the
 * checked mesh too; the cost is that a city build holds every granted roof's
 * eave-0 mesh until its plans are dropped at the end of that build.
 */
const closedMeshes = new WeakMap<
  SkeletonRoof,
  { readonly tan: number; readonly mesh: SkeletonMesh }
>();

/**
 * The roof's mesh with its eave at `eaveM`: the checked eave-0 mesh lifted
 * by `eaveM` when there is one for this slope, else stitched here. Lifting
 * moves every corner by the same height, so the welds and triangles are the
 * checked ones, and the eave corners (0 before) land exactly on `eaveM`, as
 * the wall tops do.
 */
function roofMeshAt(
  roof: SkeletonRoof,
  tan: number,
  eaveM: number,
): SkeletonMesh {
  const closed = closedMeshes.get(roof);
  if (closed === undefined || closed.tan !== tan) {
    return skeletonMesh(roof, { eaveM, slope: tan });
  }
  const positions = Float32Array.from(closed.mesh.mesh.positions);
  for (let i = 1; i < positions.length; i += 3) {
    positions[i] = (positions[i] as number) + eaveM;
  }
  return { ...closed.mesh, mesh: { ...closed.mesh.mesh, positions } };
}

/**
 * The roof over `over` with `walls` vertical, its slope flattened to keep the
 * rise within `maxRiseM`; below `tanFloor` it is cut flat at the limit
 * instead (shared walls vertical, no gables). Undefined when no run is sound.
 */
function fitRoof(
  over: Rings,
  walls: VerticalWalls,
  sharedSet: ReadonlySet<number>,
  tan: number,
  run: PlanRun,
): BestRoof | undefined {
  const { params, noteDefect } = run;
  const whole = runSkeleton(over, walls.zero);
  if (whole === undefined) return undefined;
  const fitted = Math.min(tan, params.maxRiseM / whole.ridgeT);
  if (fitted >= params.tanFloor) {
    return meshCloses(whole, fitted, noteDefect)
      ? { style: walls.style, roofRings: over, roof: whole, tan: fitted }
      : undefined;
  }
  // Too wide for a whole roof: slopes up to the limit, a flat top after it.
  const cut = runSkeleton(over, sharedSet, params.maxRiseM / params.tanFloor);
  if (cut === undefined || !meshCloses(cut, params.tanFloor, noteDefect))
    return undefined;
  return { style: "cut", roofRings: over, roof: cut, tan: params.tanFloor };
}

/** The rings the eaves follow: slopes reach past the wall, gables do not. */
function eaveRings(
  rings: readonly (readonly EnuPoint[])[],
  zero: ReadonlySet<number>,
  overhangM: number,
): EnuPoint[][] | undefined {
  if (!(overhangM > 0)) return undefined;
  const out: EnuPoint[][] = [];
  for (const [r, ring] of rings.entries()) {
    const moved = offsetRing(
      ring,
      ring.map((_, i) => (r === 0 && zero.has(i) ? 0 : overhangM)),
    );
    if (moved === undefined) return undefined;
    out.push(moved);
  }
  return out;
}

/**
 * The mesh of an invented roof on its building's ground: walls from the base
 * to the eave, the roof's slopes and caps (the roof range), its gables, and
 * the eave's underside from wall to roof edge, facing down. `ground` is the
 * building's `{ lowest, rise }`, as `buildBuildings` computes it: the walls
 * run down to the lowest ground and the eave stays above the highest.
 */
export function inventedRoofMesh(
  plan: InventedRoof,
  ground: { readonly lowest: number; readonly rise: number },
): ExtrudedBuilding {
  const base = ground.lowest;
  const eave = ground.lowest + ground.rise + plan.eaveM;
  const builder = new MeshBuilder();
  plan.rings.forEach((ring, r) => {
    addWalls(builder, ring, base, eave, r === 0);
  });
  const roof = roofMeshAt(plan.roof, plan.tan, eave);
  const roofStart = builder.vertexCount;
  builder.append(roof.mesh);
  addSoffits(builder, plan, eave);
  const built = builder.build(roof.mesh.forcedEars);
  return {
    ...built,
    ...placedMesh(built, plan.place),
    roofIsApproximate: false,
    roofVertices: { start: roofStart, end: roofStart + roof.surfaceVertices },
    roofMethod: "skeleton",
  };
}

/**
 * A mesh built in a plan's own coordinates, moved into the frame. The buffers
 * are in the render frame (x east, y up, z south): east and north take their
 * scale and offset, and a normal leans by the inverse scales and is made unit
 * again.
 */
function placedMesh(
  mesh: { readonly positions: Float32Array; readonly normals: Float32Array },
  place: PlanPlace,
): { positions: Float32Array; normals: Float32Array } {
  const positions = new Float32Array(mesh.positions.length);
  const normals = new Float32Array(mesh.normals.length);
  for (let i = 0; i + 2 < positions.length; i += 3) {
    positions[i] = (mesh.positions[i] as number) * place.xScale + place.x;
    positions[i + 1] = mesh.positions[i + 1] as number;
    positions[i + 2] =
      (mesh.positions[i + 2] as number) * place.yScale - place.y;
    const nx = (mesh.normals[i] as number) / place.xScale;
    const ny = mesh.normals[i + 1] as number;
    const nz = (mesh.normals[i + 2] as number) / place.yScale;
    const length = Math.hypot(nx, ny, nz) || 1;
    normals[i] = nx / length;
    normals[i + 1] = ny / length;
    normals[i + 2] = nz / length;
  }
  return { positions, normals };
}

/** Below this, in square metres, a soffit triangle is a sliver: skipped. */
const SLIVER_M2 = 1e-6;

/**
 * The eave's underside, wall line to roof edge, facing the ground. A gable or
 * shared wall has no overhang, so its quad has no area and is skipped.
 */
function addSoffits(
  builder: MeshBuilder,
  plan: InventedRoof,
  eave: number,
): void {
  plan.rings.forEach((ring, r) => {
    const over = plan.roofRings[r];
    if (over === undefined || over === ring) return;
    ring.forEach((a, i) => {
      const next = (i + 1) % ring.length;
      const b = ring[next] as EnuPoint;
      const c = over[next] as EnuPoint;
      const d = over[i] as EnuPoint;
      downward(builder, a, b, c, eave);
      downward(builder, a, c, d, eave);
    });
  });
}

/** One horizontal triangle at `heightM`, wound to face down. */
function downward(
  builder: MeshBuilder,
  a: EnuPoint,
  b: EnuPoint,
  c: EnuPoint,
  heightM: number,
): void {
  const twice = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (!(Math.abs(twice) / 2 > SLIVER_M2)) return;
  // Counter-clockwise in (east, north) faces down once the builder turns the
  // frame Y-up; see `addCap` in `extrude.ts`.
  const [p, q] = twice > 0 ? [b, c] : [c, b];
  builder.triangle(
    builder.vertex(a.x, heightM, a.y, 0, -1, 0),
    builder.vertex(p.x, heightM, p.y, 0, -1, 0),
    builder.vertex(q.x, heightM, q.y, 0, -1, 0),
  );
}

/** Cell size of the wall grid: a house or two across. */
const WALL_CELL_M = 16;
/** Wider than any shared-wall gap: only a pre-filter. */
const NEIGHBOUR_REACH_M = 1;

/** Every wall of every footprint, found by the cells its box touches. */
class SegmentGrid {
  private readonly cells = new Map<string, OwnedSegment[]>();

  constructor(footprints: readonly InventedFootprint[]) {
    for (const f of footprints) {
      for (const polygon of f.polygons) {
        for (const ring of polygon) {
          const open = dropClosingPoint(ring);
          open.forEach((a, i) => {
            const b = open[(i + 1) % open.length] as EnuPoint;
            const segment = { a, b, owner: f.key };
            for (const cell of this.cellsOf([a, b], NEIGHBOUR_REACH_M)) {
              const list = this.cells.get(cell);
              if (list === undefined) this.cells.set(cell, [segment]);
              else list.push(segment);
            }
          });
        }
      }
    }
  }

  /** The walls whose box comes within reach of `ring`'s box (a superset). */
  near(ring: readonly EnuPoint[]): OwnedSegment[] {
    const found = new Set<OwnedSegment>();
    for (const cell of this.cellsOf(ring, 0)) {
      for (const segment of this.cells.get(cell) ?? []) found.add(segment);
    }
    return [...found];
  }

  private cellsOf(points: readonly EnuPoint[], grow: number): string[] {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) return [];
    const out: string[] = [];
    const c = (v: number) => Math.floor(v / WALL_CELL_M);
    for (let x = c(minX - grow); x <= c(maxX + grow); x++) {
      for (let y = c(minY - grow); y <= c(maxY + grow); y++) {
        out.push(`${x},${y}`);
      }
    }
    return out;
  }
}
