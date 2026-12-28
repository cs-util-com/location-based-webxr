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
 * **One extrusion per SEGMENT, not per way**, which follows from
 * `barrierFootprints` emitting one quad per segment — and it buys the terrain
 * sampling for free: each quad stands on the ground under its own midpoint, so a
 * wall running up a hill follows it. One sample per feature is the artefact
 * `buildings.ts` records as having torn Cologne Cathedral's spires off the
 * model, and a curtain wall is far longer than a cathedral is wide.
 *
 * @see barrier-volumes.ts.md
 */

import type {
  LatLng,
  OsmFeature,
  OsmFeatureKey,
} from "../model/osm-feature.js";
import { featureKey } from "../model/osm-feature.js";
import { barrierFootprints } from "./barrier-shape.js";
import { gateOpenings } from "./barrier-gates.js";
import {
  barrierCentrelines,
  isFountainArea,
  isSolidBarrier,
  isUntaggedRetainingWall,
  resolveBarrier,
} from "./barriers.js";
import { inShortPieces, type EnuFrame, type EnuPoint } from "./enu.js";
import { extrudeBuilding, mergeMeshes, type VertexRange } from "./extrude.js";
import { fountainBasin } from "./fountain-basin.js";
import type { GroundHeights } from "./ground-for.js";
import type { MeshData } from "./mesh-data.js";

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

/** Midpoint of two lat/lng positions, good enough at segment scale. */
function midpoint(a: LatLng, b: LatLng): LatLng {
  return { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
}

/**
 * How far behind a retaining wall the ground it holds up is read, metres.
 * The terrain has a height every 12 m, so a step in the ground is a slope of
 * about that width with the wall in its middle.
 */
export const RETAINED_REACH_M = 6;

/**
 * The ground a retaining wall from `a` to `b` holds up, or -Infinity when the
 * ground does not say. The low side of a retaining wall is mapped on the right
 * of its direction, so ground that is higher there is not what it holds.
 */
function retainedHeight(
  a: EnuPoint,
  b: EnuPoint,
  groundAt: (point: EnuPoint) => number,
): number {
  const scale = RETAINED_REACH_M / Math.hypot(b.x - a.x, b.y - a.y);
  const left = { x: (a.y - b.y) * scale, y: (b.x - a.x) * scale };
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const high = groundAt({ x: middle.x + left.x, y: middle.y + left.y });
  const low = groundAt({ x: middle.x - left.x, y: middle.y - left.y });
  return high > low ? high : -Infinity;
}

/**
 * One line's worth of extruded segments.
 *
 * ONE SEGMENT AT A TIME, so the quad and the ground sample under it are the
 * same segment — that is what makes a wall follow a hillside instead of being
 * buried at one end. `barrierFootprints` drops degenerate segments, so a
 * repeated node yields no quad and no sample is wasted on it.
 */
function extrudeLine(
  line: readonly LatLng[],
  frame: EnuFrame,
  { heightM, thicknessM }: { heightM: number; thicknessM: number },
  groundAt: (position: LatLng) => number,
  retains: boolean,
): MeshData[] {
  const meshes: MeshData[] = [];

  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const from = frame.toEnu(a);
    const to = frame.toEnu(b);
    const quads = barrierFootprints([from, to], thicknessM);
    if (quads.length === 0) continue;

    const ground = finiteOrZero(groundAt(midpoint(a, b)));
    const topM = retains
      ? Math.max(
          heightM,
          retainedHeight(from, to, (p) => groundAt(frame.toLatLng(p))) - ground,
        )
      : heightM;
    for (const quad of quads) {
      meshes.push(
        extrudeBuilding([quad], {
          minHeightM: 0,
          eaveHeightM: topM,
          totalHeightM: topM,
          // FLAT, ALWAYS. `roofShape` on a wall is not a tagging question — a
          // 0.5 m-wide quad has no roof form worth generating, and a gable on
          // it would be a ridge nobody mapped.
          roofShape: "flat",
          groundHeightM: ground,
        }),
      );
    }
  }

  return meshes;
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

  for (const feature of all) {
    if (!isSolidBarrier(feature)) continue;

    const lines = barrierCentrelines(feature, gates);
    if (lines.length === 0) continue;

    const dimensions = resolveBarrier(feature.tags);
    const carried = options.heightFor?.(feature);
    const groundAt = carried ?? options.groundHeightM ?? (() => 0);
    if (isFountainArea(feature)) {
      volumes.push(...basinVolumes(feature, lines, frame, groundAt));
      continue;
    }
    // On a bridge there is no slope beside the wall to hold.
    const retains =
      carried === undefined && isUntaggedRetainingWall(feature.tags);
    const meshes = lines.flatMap((line) =>
      extrudeLine(
        carried === undefined ? line : inShortPieces(line, frame),
        frame,
        dimensions,
        groundAt,
        retains,
      ),
    );

    // A barrier whose every segment was degenerate produces no volume rather
    // than an empty one — an empty mesh in the scene is still a draw call and a
    // disposal obligation, which is the rule `chunkMeshes` already follows.
    if (meshes.length === 0) continue;

    volumes.push({
      feature: featureKey(feature),
      heightM: dimensions.heightM,
      // ONE MESH PER FEATURE, not per segment: the demo colours and chunks by
      // feature, and a hundred one-quad meshes would be a hundred entries
      // carrying the same key.
      mesh: mergeMeshes(meshes),
    });
  }

  return volumes;
}
