/**
 * Footprint + heights → a triangle mesh, as plain typed arrays.
 *
 * WHY TYPED ARRAYS AND NOT THREE.JS OBJECTS. This package must not
 * depend on `three`: it is pure data, consumable from Node, from a
 * Worker and from the Investigation harness. So the output is exactly what a
 * `BufferGeometry` wants and nothing more: `Float32Array` positions and
 * normals, `Uint32Array` indices. The consumer app does the three lines that
 * turn those into a mesh, and owns the `new Worker(...)` call — the same split
 * the framework already uses for the occupancy mesher.
 *
 * `Float32Array` also means the result **transfers** across a worker boundary
 * rather than being copied, which matters at
 * building counts.
 *
 * WHY THE MESH IS IN LOCAL METRES. See `enu.ts`: degrees are anisotropic (~36 %
 * at 50.8° N) and Mercator metres are 58 % too long there. Both errors are
 * smooth and plausible, which is what makes them expensive to find.
 *
 * @see extrude.ts.md
 */

import type { EnuPoint } from "./enu.js";
import { triangulate } from "./triangulate.js";
import type { RoofShape } from "./building-heights.js";
import type { MeshData } from "./mesh-data.js";
import { MeshBuilder } from "./mesh-data.js";
import { addPassage, type Passage } from "./passage-walls.js";
import { buildRoof, type RoofMesh, type RoofMethod } from "./roof.js";
import { addWalls } from "./walls.js";

export interface ExtrudeOptions {
  /** Where the walls start, metres above the frame's ground plane. */
  readonly minHeightM: number;
  /** Where the walls stop and the roof begins. */
  readonly eaveHeightM: number;
  /** The very top. Equals `eaveHeightM` for a flat roof. */
  readonly totalHeightM: number;
  readonly roofShape: RoofShape;
  /** `roof:direction`, degrees clockwise from north; see `RoofOptions`. */
  readonly roofDirectionDeg?: number;
  /** `roof:orientation=across`; see `RoofOptions`. */
  readonly roofOrientation?: "across";
  /** Ground elevation to offset the whole volume by. */
  readonly groundHeightM?: number;
  /**
   * Emit the underside.
   *
   * Off by default: a building's floor is never visible and doubles the cap
   * triangle count. On for a `building:part` that floats (`min_height > 0`),
   * where the underside genuinely is visible from below.
   */
  readonly includeFloor?: boolean;
  /**
   * Draw the roof's own surface alone, from both sides, and no wall or floor:
   * a volume tagged `wall=no` is a plate one looks under.
   */
  readonly omitWalls?: boolean;
  /**
   * Openings from face to face between two heights (`passage-walls.ts`), for a
   * tower that a road runs through. The roof is the same with and without.
   */
  readonly passage?: Passage | undefined;
}

/**
 * A building's buffers plus the one thing about them that is not geometry.
 *
 * `roof.ts` computes `isApproximate` carefully and its docstring promises a
 * consumer "that wants to know how much of what it draws is real can ask" — but
 * `extrudeBuilding` used to return a bare `MeshData`, so nothing could. The
 * demo substituted `roofShape === 'gabled' || roofShape === 'hipped'`, which is
 * a DIFFERENT claim: a gabled roof on an actual rectangle is exact, and that is
 * the common case the whole approximation trade rests on. The counter that
 * exists to check the census against real data was measuring something else.
 *
 * Extending `MeshData` rather than wrapping it keeps every existing consumer —
 * `mergeMeshes` included — working unchanged.
 */
export interface ExtrudedBuilding extends MeshData {
  /** True when the ROOF was approximated rather than generated exactly. */
  readonly roofIsApproximate: boolean;
  /**
   * The vertices the roof builder emitted, `[start, end)`.
   *
   * The roof's surfaces are ONE contiguous block between the walls and the
   * floor, followed by any vertical walls the roof brings (gables, a prism's
   * sides), so a consumer can tell roof from wall by position in the buffer
   * instead of by the normal. Painting by "faces up" left an onion's lower, downward-facing
   * half in the wall colour.
   */
  readonly roofVertices: VertexRange;
  /**
   * The ladder step that drew the roof (`RoofMesh.method`). A pitched tag can
   * still be drawn as a flat lid ("flat", "prism"), and the seeded palette
   * colours the roof that was drawn, not the one tagged.
   */
  readonly roofMethod: RoofMethod;
}

/** A half-open range of vertex indices, `[start, end)`. */
export interface VertexRange {
  readonly start: number;
  readonly end: number;
}

/** An empty mesh, used for footprints that cannot form a volume. */
const EMPTY: ExtrudedBuilding = {
  positions: new Float32Array(0),
  normals: new Float32Array(0),
  indices: new Uint32Array(0),
  triangleCount: 0,
  forcedEars: 0,
  roofIsApproximate: false,
  roofVertices: { start: 0, end: 0 },
  roofMethod: "flat",
};

/**
 * Extrudes a footprint into walls plus a roof.
 *
 * `rings[0]` is the outer ring; the rest are holes (courtyards). Returns an
 * empty mesh rather than throwing for input that cannot form a volume — a
 * degenerate building must cost itself and nothing else.
 */
export function extrudeBuilding(
  rings: readonly (readonly EnuPoint[])[],
  options: ExtrudeOptions,
): ExtrudedBuilding {
  const ground = options.groundHeightM ?? 0;
  const base = ground + options.minHeightM;
  const eave = ground + options.eaveHeightM;

  const cap = triangulate(rings);
  if (cap.indices.length === 0) return EMPTY;

  const builder = new MeshBuilder();
  const roofOptions = {
    shape: options.roofShape,
    eaveHeightM: eave,
    ridgeHeightM: ground + options.totalHeightM,
    ...(options.roofDirectionDeg === undefined
      ? {}
      : { directionDeg: options.roofDirectionDeg }),
    ...(options.roofOrientation === undefined
      ? {}
      : { orientation: options.roofOrientation }),
  };
  if (options.omitWalls === true) {
    const roof = buildRoof(rings, cap, roofOptions);
    addBothSides(builder, roof);
    return {
      ...builder.build(cap.forcedEars + roof.forcedEars),
      roofIsApproximate: roof.isApproximate,
      roofVertices: { start: 0, end: builder.vertexCount },
      roofMethod: roof.method,
    };
  }

  if (options.passage === undefined) addRingWalls(builder, rings, base, eave);
  else addPassage(builder, rings, cap, base, eave, options.passage);

  // ROOF, from the eaves up. `flat` closes at the eave height.
  const roof = buildRoof(rings, cap, roofOptions);
  const roofStart = builder.vertexCount;
  builder.append(roof);
  // Only the roof SURFACES: the gables and prism sides a roof brings with it
  // follow them in the block and are wall.
  const roofVertices = {
    start: roofStart,
    end: roofStart + roof.surfaceVertices,
  };

  if (options.includeFloor === true || options.minHeightM > 0) {
    // A floating part's underside IS visible from the street below, which is
    // exactly the case `building:part` + `min_height` creates.
    addCap(builder, cap, base, false);
  }

  return {
    ...builder.build(cap.forcedEars + roof.forcedEars),
    roofIsApproximate: roof.isApproximate,
    roofVertices,
    roofMethod: roof.method,
  };
}

/**
 * WALLS. Every ring contributes walls, holes included — a courtyard has
 * inner-facing walls, and omitting them leaves a building you can see through
 * from inside the yard.
 */
function addRingWalls(
  builder: MeshBuilder,
  rings: readonly (readonly EnuPoint[])[],
  base: number,
  eave: number,
): void {
  // Outer rings face outward, holes face inward. Getting this wrong makes a
  // courtyard invisible under backface culling while looking fine in tests.
  rings.forEach((ring, r) => addWalls(builder, ring, base, eave, r === 0));
}

/** Adds the surfaces of `roof`, without its gables, and their undersides. */
function addBothSides(builder: MeshBuilder, roof: RoofMesh): void {
  const { positions: p, normals: n, indices } = roof;
  // The buffers are in the render frame (north is -z), `vertex` takes ENU.
  for (const side of [1, -1]) {
    const start = builder.vertexCount;
    for (let i = 0; i < 3 * roof.surfaceVertices; i += 3) {
      builder.vertex(
        p[i]!,
        p[i + 1]!,
        -p[i + 2]!,
        side * n[i]!,
        side * n[i + 1]!,
        side * -n[i + 2]!,
      );
    }
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
      if (Math.max(a, b, c) >= roof.surfaceVertices) continue;
      // `triangle` reverses what it is given, for the same change of frame.
      if (side === 1) builder.triangle(start + a, start + c, start + b);
      else builder.triangle(start + a, start + b, start + c);
    }
  }
}

/** Adds a horizontal cap at `heightM`. `up` chooses which way it faces. */
function addCap(
  builder: MeshBuilder,
  cap: ReturnType<typeof triangulate>,
  heightM: number,
  up: boolean,
): void {
  const ny = up ? 1 : -1;
  const base = cap.vertices.map((p) =>
    builder.vertex(p.x, heightM, p.y, 0, ny, 0),
  );
  for (let i = 0; i + 2 < cap.indices.length; i += 3) {
    const a = base[cap.indices[i] as number];
    const b = base[cap.indices[i + 1] as number];
    const c = base[cap.indices[i + 2] as number];
    if (a === undefined || b === undefined || c === undefined) continue;
    // The triangulator emits counter-clockwise triangles in the XY plane; seen
    // from above with Y up that is already front-facing, so a downward cap
    // reverses.
    if (up) builder.triangle(a, c, b);
    else builder.triangle(a, b, c);
  }
}

/**
 * Merges meshes into one buffer.
 *
 * Batching matters more than it looks: one draw call per building is what makes
 * a city block unrenderable on a phone. **Batch per res-8 or res-9 cell, never
 * per fetch tile** — a fetch tile is res 7 (2.81 km across), and one merged
 * geometry spanning 2.8 km defeats frustum culling entirely, since the batch is
 * only ever wholly visible or wholly not. The fetch resolution and the render
 * batch resolution are different concerns.
 */
export function mergeMeshes(meshes: readonly MeshData[]): MeshData {
  const builder = new MeshBuilder();
  let forcedEars = 0;
  for (const mesh of meshes) {
    builder.append(mesh);
    forcedEars += mesh.forcedEars;
  }
  return builder.build(forcedEars);
}
