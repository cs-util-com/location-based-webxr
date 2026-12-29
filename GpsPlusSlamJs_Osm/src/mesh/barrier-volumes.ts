/**
 * Barriers → drawn volumes. The drawn half of `barriers.ts`.
 *
 * `barriers.ts` knows how tall a wall is and `barrier-shape.ts` what ground it
 * covers, and `nav/obstacles.ts` blocks agents with both. **So the walls must
 * be on screen too**: an NPC pathing around geometry the viewer cannot see
 * demonstrates nothing.
 *
 * **The centreline comes from `barrierCentrelines`, not from a local copy.**
 * The index and the drawing must agree exactly — a wall drawn where nothing is
 * indexed lets an agent walk through something visible, and a wall indexed where
 * nothing is drawn produces a detour around thin air. Both would be diagnosed in
 * the wrong file.
 *
 * **The top of a wall follows the ground** (`sloped-walls.ts`): it is as tall as
 * its tag says at both ends of every segment, and a long segment bends where
 * the ground does. Level from end to end, a wall up a hill stood tens of
 * metres over the ground at its foot.
 *
 * @see barrier-volumes.ts.md
 */

import type {
  LatLng,
  OsmFeature,
  OsmFeatureKey,
} from "../model/osm-feature.js";
import { featureKey } from "../model/osm-feature.js";
import { gateOpenings, NO_GATES } from "./barrier-gates.js";
import {
  barrierCentrelines,
  isFountainArea,
  isSolidBarrier,
  isUntaggedRetainingWall,
  resolveBarrier,
} from "./barriers.js";
import { segmentsOf } from "./bridge-surfaces.js";
import { isBuilding, isBuildingPart } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { VertexRange } from "./extrude.js";
import { fountainBasin } from "./fountain-basin.js";
import type { GroundHeights } from "./ground-for.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import {
  addBand,
  addWallArea,
  wallArea,
  type WallFooting,
  type WallHeights,
} from "./sloped-walls.js";
import { GATE_DEPTH_M, tunnelEnds, type TunnelEnd } from "./tunnel-mouths.js";

/** One drawn barrier, with the provenance to trace it back to OSM. */
export interface BarrierVolume {
  readonly feature: OsmFeatureKey;
  /**
   * The height the volume was extruded to, metres above the ground under it.
   * An untagged retaining wall may be drawn taller (`retainedHeight`): it
   * blocks the same steps at either height.
   *
   * **The same number `nav/obstacles.ts` indexes**, and carried so a consumer
   * can check that rather than trust it. A drawn wall and an indexed wall that
   * disagreed would show an agent detouring around nothing.
   */
  readonly heightM: number;
  readonly mesh: MeshData;
  /** A fountain's water surfaces within `mesh`; absent for a wall. */
  readonly water?: readonly VertexRange[];
  /**
   * Where a wall that is mapped as a building stands, and its highest point,
   * metres. The buildings leave such a wall out, and the map may name a place
   * by it.
   */
  readonly place?: {
    readonly footprint: readonly EnuPoint[];
    readonly topM: number;
  };
}

export interface BuildBarriersOptions {
  readonly frame: EnuFrame;
  /** Ground elevation per position, metres. Defaults to 0 everywhere. */
  readonly groundHeightM?: (position: LatLng) => number;
  /** The height of what a bridge carries (`ground-for.ts`). */
  readonly heightFor?: GroundHeights["heightFor"];
}

/**
 * A NON-FINITE SAMPLE FALLS BACK TO ZERO rather than propagating. `NaN`
 * vertices reach three.js, which draws nothing and reports no error — a wall
 * that silently does not exist.
 */
function finiteOrZero(ground: number): number {
  return Number.isFinite(ground) ? ground : 0;
}

/**
 * How far behind a retaining wall the ground it holds up is read, metres.
 * The terrain has a height every 12 m, so a step in the ground is a slope of
 * about that width with the wall in its middle.
 */
export const RETAINED_REACH_M = 6;

/**
 * The ground that a retaining wall from `a` to `b` holds up at its point `p`, or
 * -Infinity when the ground does not say. The low side of a retaining wall is
 * mapped on the right of its direction, so ground that is higher there is not
 * what it holds.
 */
function retainedHeight(
  [a, b]: Stretch,
  p: EnuPoint,
  groundAt: (point: EnuPoint) => number,
): number {
  const scale = RETAINED_REACH_M / Math.hypot(b.x - a.x, b.y - a.y);
  const left = { x: (a.y - b.y) * scale, y: (b.x - a.x) * scale };
  const high = groundAt({ x: p.x + left.x, y: p.y + left.y });
  const low = groundAt({ x: p.x - left.x, y: p.y - left.y });
  return Number.isFinite(high) && high > low ? high : -Infinity;
}

/** A piece of a wall, and whether it may grow to the ground it holds up. */
type Stretch = readonly [from: EnuPoint, to: EnuPoint, retains: boolean];

/**
 * A segment of a retaining wall, cut where a tunnel opens in it: grown there,
 * the wall would close the mouth. A wall BESIDE the way into a tunnel does not
 * cross its axis and is left whole.
 */
function aroundMouths(
  from: EnuPoint,
  to: EnuPoint,
  mouths: readonly TunnelEnd[],
): Stretch[] {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const openings = mouths.flatMap(({ at, into, halfM }) => {
    const across = u.x * into.y - u.y * into.x;
    const [x, y] = [at.x - from.x, at.y - from.y];
    const along = (x * into.y - y * into.x) / across;
    const beyond = (x * u.y - y * u.x) / across;
    return Math.abs(beyond) <= GATE_DEPTH_M &&
      along > -halfM &&
      along < length + halfM
      ? [[along - halfM, along + halfM] as const]
      : [];
  });
  const cuts = [0, ...openings.flat(), length]
    .map((metres) => Math.min(length, Math.max(0, metres)))
    .sort((a, b) => a - b);
  const pointAt = (metres: number): EnuPoint => ({
    x: from.x + u.x * metres,
    y: from.y + u.y * metres,
  });
  return cuts.slice(1).flatMap((end, i): Stretch[] => {
    const start = cuts[i]!;
    if (end === start) return [];
    const middle = (start + end) / 2;
    const isOpen = openings.some(([a, b]) => middle > a && middle < b);
    return [[pointAt(start), pointAt(end), !isOpen]];
  });
}

/** The lines of a barrier, segment by segment, along the ground. */
function wallAlong(
  lines: readonly (readonly LatLng[])[],
  frame: EnuFrame,
  { heightM, thicknessM }: { heightM: number; thicknessM: number },
  groundAt: (point: EnuPoint) => number,
  /** The tunnels that may open in a retaining wall; undefined for any other. */
  mouths: readonly TunnelEnd[] | undefined,
  footing: WallFooting,
): MeshData {
  const builder = new MeshBuilder();
  const heightsOf =
    (stretch: Stretch) =>
    (p: EnuPoint, ground = groundAt(p)): WallHeights => {
      const held = stretch[2]
        ? retainedHeight(stretch, p, groundAt)
        : -Infinity;
      return { ground, top: Math.max(ground + heightM, held) };
    };
  const segments = lines.flatMap((line) =>
    segmentsOf(line.map((position) => frame.toEnu(position))),
  );
  for (const [from, to] of segments) {
    const whole: Stretch = [from, to, mouths !== undefined];
    // ONLY A WALL THAT GROWS is cut: every other one hides no mouth.
    const isCut =
      mouths !== undefined &&
      [0, 0.5, 1].some((t) => {
        const { ground, top } = heightsOf(whole)({
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t,
        });
        return top > ground + heightM;
      });
    const stretches = isCut ? aroundMouths(from, to, mouths) : [whole];
    for (const stretch of stretches) {
      const [a, b] = stretch;
      addBand(builder, [a, b], thicknessM, heightsOf(stretch), footing);
    }
  }
  return builder.build();
}

/** The highest corner of a mesh that has one. */
function topOfMesh({ positions }: MeshData): number {
  let top = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    top = Math.max(top, positions[i]!);
  }
  return top;
}

/** A wall mapped by its outline, filled; nothing where its outline is. */
function filledWall(
  feature: OsmFeature,
  lines: readonly (readonly LatLng[])[],
  { frame }: BuildBarriersOptions,
  groundAt: (point: EnuPoint) => number,
  footing: WallFooting,
): Pick<BarrierVolume, "mesh" | "place"> | undefined {
  const areas = wallArea(feature, frame);
  if (areas === undefined) return undefined;
  // A GATE opens the outline, which alone can show the opening. A building was
  // never drawn with one. THE POINTS, not how many: a gate can take as many
  // corners as its two sides add.
  const isHouse = isBuilding(feature) || isBuildingPart(feature);
  const isOpened =
    !isHouse &&
    JSON.stringify(lines) !==
      JSON.stringify(barrierCentrelines(feature, NO_GATES));
  if (isOpened) return undefined;
  const { heightM } = resolveBarrier(feature.tags);
  const builder = new MeshBuilder();
  let forcedEars = 0;
  for (const rings of areas) {
    forcedEars += addWallArea(
      builder,
      rings,
      (p, ground = groundAt(p)) => ({ ground, top: ground + heightM }),
      footing,
    );
  }
  const mesh = builder.build(forcedEars);
  if (!isHouse || mesh.triangleCount === 0) return { mesh };
  return { mesh, place: { footprint: areas[0]![0]!, topM: topOfMesh(mesh) } };
}

/** The basin of a fountain area; none when its rings enclose nothing. */
function basinVolumes(
  feature: OsmFeature,
  lines: readonly (readonly LatLng[])[],
  frame: EnuFrame,
  groundAt: (position: LatLng) => number,
): BarrierVolume[] {
  const dimensions = resolveBarrier(feature.tags);
  const basin = fountainBasin(
    lines.map((line) => line.map((p) => frame.toEnu(p))),
    dimensions,
    (point) => finiteOrZero(groundAt(frame.toLatLng(point))),
  );
  if (basin === undefined) return [];
  return [
    { feature: featureKey(feature), heightM: dimensions.heightM, ...basin },
  ];
}

/** What is drawn of one solid barrier along `lines`; at most one volume. */
function volumeOf(
  feature: OsmFeature,
  lines: readonly (readonly LatLng[])[],
  options: BuildBarriersOptions,
  mouthsOf: () => readonly TunnelEnd[],
): BarrierVolume[] {
  const { frame } = options;
  const dimensions = resolveBarrier(feature.tags);
  const carried = options.heightFor?.(feature);
  const groundAt = carried ?? options.groundHeightM ?? (() => 0);
  if (isFountainArea(feature)) {
    return basinVolumes(feature, lines, frame, groundAt);
  }
  // On a bridge there is no slope beside the wall to hold.
  const retains =
    carried === undefined && isUntaggedRetainingWall(feature.tags);
  const groundOf = (p: EnuPoint) => groundAt(frame.toLatLng(p));
  const footing = carried === undefined ? "terrain" : "deck";
  const drawn: Pick<BarrierVolume, "mesh" | "place"> = filledWall(
    feature,
    lines,
    options,
    groundOf,
    footing,
  ) ?? {
    mesh: wallAlong(
      lines,
      frame,
      dimensions,
      groundOf,
      retains ? mouthsOf() : undefined,
      footing,
    ),
  };

  // A barrier whose every segment was degenerate produces no volume rather
  // than an empty one: an empty mesh in the scene is still a draw call and a
  // disposal obligation, which is the rule `chunkMeshes` already follows.
  if (drawn.mesh.triangleCount === 0) return [];

  return [
    {
      feature: featureKey(feature),
      heightM: dimensions.heightM,
      // ONE MESH PER FEATURE, not per segment: the demo colours and chunks by
      // feature, and a hundred one-quad meshes would be a hundred entries
      // carrying the same key.
      ...drawn,
    },
  ];
}

/**
 * Extrudes every solid barrier in `features` into a volume.
 *
 * Features that are not solid barriers are ignored, and a barrier whose geometry
 * cannot form a line is skipped rather than throwing — a one-node way and an
 * empty way are both ordinary Overpass output. Same contract as
 * `buildBuildings`.
 */
export function buildBarriers(
  features: Iterable<OsmFeature>,
  options: BuildBarriersOptions,
): BarrierVolume[] {
  const { frame } = options;
  const volumes: BarrierVolume[] = [];
  // MATERIALISED, because `features` is an `Iterable` and the gate pass has to
  // read all of it before the barrier pass can use the result.
  const all = [...features];
  // THE SAME GATES `nav/obstacles.ts` BUILDS, from the same feature set. Both
  // derive it rather than share an instance, and both are handed the same list
  // by their caller — so what is drawn and what is indexed open in the same
  // places.
  const gates = gateOpenings(all);
  let mouths: TunnelEnd[] | undefined;
  const mouthsOf = () => (mouths ??= tunnelEnds(all, frame));

  for (const feature of all) {
    if (!isSolidBarrier(feature)) continue;

    const lines = barrierCentrelines(feature, gates);
    if (lines.length === 0) continue;

    volumes.push(...volumeOf(feature, lines, options, mouthsOf));
  }

  return volumes;
}
