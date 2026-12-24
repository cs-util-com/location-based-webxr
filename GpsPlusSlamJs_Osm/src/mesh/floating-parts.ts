/**
 * Which raised `building:part`s stand on nothing, and how far down each one
 * has to reach.
 *
 * WHY IT EXISTS. An outline is hidden by how much of it its parts cover IN
 * PLAN (`part-coverage.ts`), whatever height they start at. Parts that all
 * start at 150 m hide the outline that was the shaft, and the tower is drawn
 * as its top alone, floating over the roofs. A lower part that is missing, was
 * refused as geometry, or is too short because its height is only a guess
 * leaves the same picture.
 *
 * THE RULE IS CONTACT, NOT AN AREA OR A GAP SIZE. A raised volume is held when
 * a chain of touching volumes leads from it to one that needs no support. That
 * keeps every gap a building really has: a bridge between two towers, an arch
 * on its legs, a cornice, a pod on a thin shaft. Only what no such chain holds
 * is brought down, and never where the tags say the air is meant or where it
 * starts low enough to be a gate, an arcade or a house on stilts. A roof or a
 * balcony with air under it carries, but nothing hangs from it: it hangs on
 * the tower itself.
 *
 * @see floating-parts.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import type { PlanarPoint } from "../spatial/point-in-ring.js";

/** A volume as the rule sees it: plan in METRES, heights over the base. */
export interface StandingVolume {
  /** The outer ring of every polygon. Holes are ignored (see the sidecar). */
  readonly outers: readonly (readonly PlanarPoint[])[];
  readonly baseM: number;
  readonly topM: number;
  /** True when no `height` tag gives `topM`, so the real top may be higher. */
  readonly topIsGuess: boolean;
  /** Where the map starts the whole building: no new base lies below it. */
  readonly floorM: number;
  /**
   * True when it stands wherever it starts: an outline or a tall structure,
   * whose own `min_height` is the map's word for the whole building.
   */
  readonly anchored: boolean;
  /**
   * True for a part with a gap the map means (`gapIsMeant`). It keeps its base
   * at any height, but does not hold up the tower it may hang on.
   */
  readonly gapMeant: boolean;
}

/** Two volumes this far apart in height still touch: one storey, metres. */
const CONTACT_HEIGHT_M = 3;
/** Two volumes this far apart in plan still touch, metres. */
const CONTACT_PLAN_M = 0.5;
/**
 * A volume starting no higher than this may have air under it, metres. The
 * sweep behind the three values is in the sidecar.
 */
const GATE_M = 15;
/** The thickest volume taken for a skyway, metres: four storeys. */
const SKYWAY_THICKNESS_M = 12;
/**
 * A roof at this share of a block's base is what is left of its support. Half,
 * because a storey is guessed at 3 m and is hardly ever more than 6 m high.
 */
const SUPPORT_SHARE = 0.5;

/** `building` and `building:part` values of a volume with air under it. */
const RAISED_KINDS: ReadonlySet<string> = new Set([
  "roof",
  "canopy",
  "carport",
  "bridge",
  "arch",
  "balcony",
  "corridor",
]);

/** True when the tags say that the air under the volume is meant. */
export function gapIsMeant(tags: OsmTags): boolean {
  const bridge = tags["bridge"];
  return (
    RAISED_KINDS.has(tags["building:part"] ?? "") ||
    RAISED_KINDS.has(tags["building"] ?? "") ||
    (bridge !== undefined && bridge !== "no") ||
    tags["man_made"] === "bridge"
  );
}

/**
 * The new base of every volume that has to be brought down, by its index in
 * `volumes`: the top of the support that ends too low, else the lowest top found
 * under it or the ground, and never below its `floorM`. A volume that is not in
 * the map keeps its own base. Never throws; independent of the input's order.
 */
export function basesOfFloating(
  volumes: readonly StandingVolume[],
): Map<number, number> {
  const lowered = new Map<number, number>();
  // A city without a high part pays nothing more.
  if (volumes.every(stands)) return lowered;

  const plans = volumes.map(planOf);
  const near = touchingBoxes(
    plans.map(({ bounds }) => bounds),
    volumes.map((v) => !isSupport(v)),
  );
  const held = heldVolumes(volumes, plans, near);
  for (const [i, v] of volumes.entries()) {
    if (stands(v) || held.has(i)) continue;
    const below = (near.get(i) ?? []).filter(
      (j) => (volumes[j] as StandingVolume).baseM < v.baseM,
    );
    const roofs = roofsUnder(i, below, volumes, plans);
    // A part on another part of the same floating block stays on it, also
    // where it is the wider of the two.
    if (roofs.highest >= v.baseM - CONTACT_HEIGHT_M) continue;
    // On a support that only ends too low the block keeps its overhang. A low
    // roof is no support: down to the lowest, so nothing hangs beside it.
    const onSupport = roofs.highest >= v.baseM * SUPPORT_SHARE;
    lowered.set(
      i,
      Math.max(v.floorM, onSupport ? roofs.highest : roofs.lowest),
    );
  }
  return lowered;
}

/** Whether a volume keeps its base, whatever is around it. */
function stands(v: StandingVolume): boolean {
  return v.gapMeant || isSupport(v);
}

/** Whether a volume needs nothing below it and holds whatever touches it. */
function isSupport(v: StandingVolume): boolean {
  return v.anchored || v.baseM <= Math.max(GATE_M, v.floorM);
}

/**
 * The volumes a chain of touching ones leads to from a support, and then those
 * that parts with a meant gap carry. A skyway needs two held neighbours that
 * may reach it: with one, the thin top of a tower would hang on any house
 * beside it that has no height.
 */
function heldVolumes(
  volumes: readonly StandingVolume[],
  plans: readonly Plan[],
  near: ReadonlyMap<number, readonly number[]>,
): Set<number> {
  const held = new Set<number>();
  const ends = new Map<number, number>();
  const reaches = (i: number, j: number): boolean => {
    if (touch(i, j, volumes, plans)) return true;
    // A part with a meant gap stands without the two ends of a skyway. Held by
    // them, it would hand the hold down to the tower top it lies on.
    if ((volumes[j] as StandingVolume).gapMeant) return false;
    if (!mayCarrySkyway(i, j, volumes, plans)) return false;
    const count = (ends.get(j) ?? 0) + 1;
    ends.set(j, count);
    return count >= 2;
  };
  const spread = (
    from: (v: StandingVolume) => boolean,
    mayHold: (i: number, j: number) => boolean,
  ): void => {
    const queue = [...near.keys()].filter(
      (i) => !held.has(i) && from(volumes[i] as StandingVolume),
    );
    for (const i of queue) held.add(i);
    for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
      for (const j of near.get(i) ?? []) {
        if (held.has(j) || !mayHold(i, j) || !reaches(i, j)) continue;
        held.add(j);
        queue.push(j);
      }
    }
  };
  spread(isSupport, () => true);
  // SUPPORTS FIRST: a part with a meant gap that a tower holds is a link of
  // that chain like any other. The rest only carry, link by link upwards.
  spread(stands, (i, j) =>
    mayCarry(volumes[i] as StandingVolume, volumes[j] as StandingVolume),
  );
  return held;
}

/**
 * Whether a volume that hangs in the air itself may hold `other`: never one
 * that starts below it, and only one as thin as a deck. A balcony at the foot
 * of a tower top starts as high as the top and is no support for it. A thick
 * volume ON a bridge needs no hold: it already rests on the roof under it.
 */
function mayCarry(hanging: StandingVolume, other: StandingVolume): boolean {
  return (
    other.baseM >= hanging.baseM &&
    other.topM - other.baseM <= SKYWAY_THICKNESS_M
  );
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface Plan {
  readonly outers: readonly (readonly PlanarPoint[])[];
  readonly bounds: Bounds;
}

function planOf({ outers }: StandingVolume): Plan {
  const bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  };
  for (const ring of outers) {
    for (const p of ring) {
      bounds.minX = Math.min(bounds.minX, p.x);
      bounds.maxX = Math.max(bounds.maxX, p.x);
      bounds.minY = Math.min(bounds.minY, p.y);
      bounds.maxY = Math.max(bounds.maxY, p.y);
    }
  }
  return { outers, bounds };
}

/** Height of a band of the plan in `touchingBoxes`, metres: a few houses. */
const BAND_M = 64;

/**
 * Every pair whose boxes come within `CONTACT_PLAN_M`, both ways and once each,
 * leaving out the pairs in which neither is `raised`. A sweep along x in each
 * band of y, so a volume meets its surroundings and never the rest of the city.
 * Exported for its spec, which compares it with a loop over all pairs.
 */
export function touchingBoxes(
  boxes: readonly Bounds[],
  raised: readonly boolean[],
): Map<number, number[]> {
  const near = new Map<number, number[]>();
  const link = (from: number, to: number): void => {
    const list = near.get(from);
    if (list === undefined) near.set(from, [to]);
    else list.push(to);
  };
  const order = boxes
    .map((b, i) => ({ i, b, raised: raised[i] === true }))
    .sort((a, b) => a.b.minX - b.b.minX);
  type Item = (typeof order)[number];
  /** The volumes the sweep has not left behind yet, by band. */
  const bands = new Map<number, { raised: Item[]; standing: Item[] }>();
  for (const next of order) {
    const last = bandOf(next.b.maxY + CONTACT_PLAN_M);
    for (let band = bandOf(next.b.minY); band <= last; band += 1) {
      let open = bands.get(band);
      if (open === undefined) {
        open = { raised: [], standing: [] };
        bands.set(band, open);
      }
      const reaches = ({ b }: Item) => b.maxX + CONTACT_PLAN_M >= next.b.minX;
      open.raised = open.raised.filter(reaches);
      if (next.raised) open.standing = open.standing.filter(reaches);
      const others = next.raised
        ? [...open.raised, ...open.standing]
        : open.raised;
      for (const { i, b } of others) {
        // A pair that shares several bands is taken in one of them.
        const from = Math.max(b.minY, next.b.minY);
        if (bandOf(from) !== band) continue;
        if (from > Math.min(b.maxY, next.b.maxY) + CONTACT_PLAN_M) continue;
        link(i, next.i);
        link(next.i, i);
      }
      (next.raised ? open.raised : open.standing).push(next);
    }
  }
  return near;
}

function bandOf(y: number): number {
  return Math.floor(y / BAND_M);
}

/** Whether two volumes meet: in height, and side by side or one on another. */
function touch(
  i: number,
  j: number,
  volumes: readonly StandingVolume[],
  plans: readonly Plan[],
): boolean {
  const a = volumes[i] as StandingVolume;
  const b = volumes[j] as StandingVolume;
  if (a.baseM > b.topM + CONTACT_HEIGHT_M) return false;
  if (b.baseM > a.topM + CONTACT_HEIGHT_M) return false;
  return meetInPlan(plans[i] as Plan, plans[j] as Plan);
}

function meetInPlan(p: Plan, q: Plan): boolean {
  return cornerNear(p, q) || cornerNear(q, p) || sharedSamples(p, q).length > 0;
}

/**
 * Whether volume `j` is as thin as a skyway and ends beside volume `i`, whose
 * guessed top is too low to reach it but may be wrong. Beside, not over: under
 * a block its shaft's guessed top is what the block has to come down to.
 */
function mayCarrySkyway(
  i: number,
  j: number,
  volumes: readonly StandingVolume[],
  plans: readonly Plan[],
): boolean {
  const tower = volumes[i] as StandingVolume;
  const deck = volumes[j] as StandingVolume;
  if (!tower.topIsGuess || tower.topM > deck.baseM) return false;
  if (deck.topM - deck.baseM > SKYWAY_THICKNESS_M) return false;
  const p = plans[i] as Plan;
  const q = plans[j] as Plan;
  const atEdge = (point: PlanarPoint): boolean =>
    [...p.outers, ...q.outers].some((ring) =>
      nearEdge(ring, point, CONTACT_PLAN_M),
    );
  return meetInPlan(p, q) && sharedSamples(p, q).every(atEdge);
}

/** Whether a corner of `a` lies in `b` or within `CONTACT_PLAN_M` of its edge. */
function cornerNear(a: Plan, b: Plan): boolean {
  return a.outers.some((ring) =>
    ring.some(
      (p) =>
        inBounds(b.bounds, p, CONTACT_PLAN_M) &&
        (inPlan(b, p) ||
          b.outers.some((edge) => nearEdge(edge, p, CONTACT_PLAN_M))),
    ),
  );
}

/** Samples per axis where two plans are compared or one is looked under. */
const SAMPLES_PER_AXIS = 16;

/**
 * Samples in both plans. They also find two plans crossing without a corner in
 * each other: a cross of two slabs.
 */
function sharedSamples(a: Plan, b: Plan): PlanarPoint[] {
  const shared = {
    minX: Math.max(a.bounds.minX, b.bounds.minX),
    maxX: Math.min(a.bounds.maxX, b.bounds.maxX),
    minY: Math.max(a.bounds.minY, b.bounds.minY),
    maxY: Math.min(a.bounds.maxY, b.bounds.maxY),
  };
  if (shared.minX >= shared.maxX || shared.minY >= shared.maxY) return [];
  return samplesOf(shared).filter((p) => inPlan(a, p) && inPlan(b, p));
}

/**
 * What is seen from the underside of volume `i`: over its samples, the least
 * and the greatest of the highest tops below. A sample that sees the ground
 * counts 0, so nothing is left hanging over a low part at its foot. The middle
 * of each volume below is a sample too: a mast can stand between the others.
 */
function roofsUnder(
  i: number,
  below: readonly number[],
  volumes: readonly StandingVolume[],
  plans: readonly Plan[],
): { readonly lowest: number; readonly highest: number } {
  const plan = plans[i] as Plan;
  const middles = below.map((j) => {
    const { minX, maxX, minY, maxY } = (plans[j] as Plan).bounds;
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  });
  const tops = [...samplesOf(plan.bounds), ...middles]
    .filter((p) => inPlan(plan, p))
    .map((p) =>
      below
        .filter((j) => inPlan(plans[j] as Plan, p))
        .reduce(
          (top, j) => Math.max(top, (volumes[j] as StandingVolume).topM),
          0,
        ),
    );
  // A plan too thin for its own grid saw nothing: the ground.
  if (tops.length === 0) return { lowest: 0, highest: 0 };
  return { lowest: Math.min(...tops), highest: Math.max(...tops) };
}

function samplesOf(b: Bounds): PlanarPoint[] {
  const points: PlanarPoint[] = [];
  for (let i = 0; i < SAMPLES_PER_AXIS; i += 1) {
    for (let j = 0; j < SAMPLES_PER_AXIS; j += 1) {
      points.push({
        x: b.minX + ((i + 0.5) / SAMPLES_PER_AXIS) * (b.maxX - b.minX),
        y: b.minY + ((j + 0.5) / SAMPLES_PER_AXIS) * (b.maxY - b.minY),
      });
    }
  }
  return points;
}

function inPlan(plan: Plan, p: PlanarPoint): boolean {
  return (
    inBounds(plan.bounds, p, 0) &&
    plan.outers.some((ring) => containsPoint(ring, p))
  );
}

/** Whether `p` is in the box grown by `margin`. */
function inBounds(b: Bounds, p: PlanarPoint, margin: number): boolean {
  return (
    p.x >= b.minX - margin &&
    p.x <= b.maxX + margin &&
    p.y >= b.minY - margin &&
    p.y <= b.maxY + margin
  );
}

/** Whether `p` is within `reach` of an edge of the ring. */
function nearEdge(
  ring: readonly PlanarPoint[],
  p: PlanarPoint,
  reach: number,
): boolean {
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length] as PlanarPoint;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    const along =
      length2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2;
    const t = Math.min(1, Math.max(0, along));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= reach;
  });
}
