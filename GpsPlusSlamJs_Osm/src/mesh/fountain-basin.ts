/**
 * The basin of a fountain mapped as an area: a stone rim with water inside.
 *
 * The rim is the barrier `barriers.ts` resolves, so it is drawn where the
 * obstacle index has it. This adds the water, and stands both on one level:
 * water does not follow a slope.
 *
 * @see fountain-basin.ts.md
 */

import { barrierFootprints } from "./barrier-shape.js";
import type { BarrierDimensions } from "./barriers.js";
import type { EnuPoint } from "./enu.js";
import { extrudeBuilding, mergeMeshes, type VertexRange } from "./extrude.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import { triangulate } from "./triangulate.js";

/** How far the water stands below the top of the rim, metres. */
export const FOUNTAIN_FREEBOARD_M = 0.15;

/**
 * Where the top of the rim along `ring` lies. ON THE HIGHEST GROUND of the
 * ring, or the uphill side would lie buried.
 */
const rimTopM = (
  ring: readonly EnuPoint[],
  heightM: number,
  groundAt: (point: EnuPoint) => number,
): number => Math.max(...ring.map(groundAt)) + heightM;

/** The level of the water in the basin along `ring`, metres. */
export const basinWaterLevelM = (
  ring: readonly EnuPoint[],
  heightM: number,
  groundAt: (point: EnuPoint) => number,
): number => rimTopM(ring, heightM, groundAt) - FOUNTAIN_FREEBOARD_M;

export interface FountainBasin {
  readonly mesh: MeshData;
  /** The vertices of the water surfaces, for the water's own colour. */
  readonly water: readonly VertexRange[];
}

/**
 * The basin along `rings` (outer rings, ENU metres), or undefined when no
 * ring encloses anything. `groundAt` must answer finite metres.
 */
export function fountainBasin(
  rings: readonly (readonly EnuPoint[])[],
  { heightM, thicknessM }: BarrierDimensions,
  groundAt: (point: EnuPoint) => number,
): FountainBasin | undefined {
  const meshes: MeshData[] = [];
  const water: VertexRange[] = [];
  let start = 0;
  const add = (mesh: MeshData): void => {
    meshes.push(mesh);
    start += mesh.positions.length / 3;
  };
  for (const ring of rings) {
    const topM = rimTopM(ring, heightM, groundAt);
    const surface = waterSurface(
      ring,
      basinWaterLevelM(ring, heightM, groundAt),
    );
    if (surface === undefined) continue;
    water.push({ start, end: start + surface.positions.length / 3 });
    add(surface);
    const footM = Math.min(...ring.map(groundAt));
    for (const quad of barrierFootprints(ring, thicknessM)) {
      add(
        extrudeBuilding([quad], {
          minHeightM: 0,
          eaveHeightM: topM - footM,
          totalHeightM: topM - footM,
          roofShape: "flat",
          groundHeightM: footM,
        }),
      );
    }
  }
  return meshes.length === 0 ? undefined : { mesh: mergeMeshes(meshes), water };
}

function waterSurface(
  ring: readonly EnuPoint[],
  heightM: number,
): MeshData | undefined {
  const { vertices, indices, forcedEars } = triangulate([ring]);
  if (indices.length === 0) return undefined;
  const builder = new MeshBuilder();
  for (const p of vertices) builder.vertex(p.x, heightM, p.y, 0, 1, 0);
  for (let i = 0; i < indices.length; i += 3) {
    // Reversed, as in `plates.ts`: flat shading reads the winding.
    builder.triangle(indices[i]!, indices[i + 2]!, indices[i + 1]!);
  }
  return builder.build(forcedEars);
}
