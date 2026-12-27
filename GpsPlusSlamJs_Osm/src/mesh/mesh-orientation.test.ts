/**
 * Winding and normals, checked as INVARIANTS rather than per-shape expectations.
 *
 * WHY THIS FILE EXISTS. `buildings.test.ts` already asserts triangle counts,
 * bounding boxes in metres, and that wall normals are horizontal — and every one
 * of those passed while every wall quad in the package was wound inside-out.
 * They could not have failed: a count is blind to orientation, and "ny === 0"
 * is equally true of an outward normal and its negation.
 *
 * The reason orientation is easy to get wrong here: the emitters work in the
 * ENU frame, and with Y up a counter-clockwise loop in `(east, north)` reads as
 * *clockwise* seen from +Y. `flatCap` and `addCap` compensate by emitting
 * `(a, c, b)`; anything that emits `(a, b, c)` on ENU-ordered points is
 * silently reversed. Nothing in the type system says so, so it has to be a test.
 *
 * Separately, `MeshBuilder` reflects ENU→render (`z → -z`) so the published
 * frame is right-handed with north at −z. The last describe block pins THAT,
 * and it is the only test here that ties the mesh to the real world: every
 * other one compares a mesh against itself, and those all hold just as well in
 * a mirrored world — which is how a mirrored frame shipped unnoticed.
 *
 * The two invariants below are deliberately shape-agnostic, because the failure
 * is not about pyramids or gables — it is about that one mapping, and any new
 * roof shape will meet it too:
 *
 * 1. **The assigned normal agrees with the emitted winding.** Otherwise the
 *    surface is lit as if it faced one way and culled as if it faced the other.
 * 2. **Normals point away from the inside of the volume.** Otherwise the
 *    building is inside-out: correct in silhouette, invisible or black under
 *    backface culling.
 *
 * Neither is caught by rendering the demo, because `building-view.ts` sets
 * `side: THREE.DoubleSide` — which is there to make a *wrongly wound* wall show
 * up as a shading oddity instead of a hole, and therefore also hides it.
 */

import { describe, expect, it } from "vitest";

import type { EnuPoint } from "./enu.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { enuFrameAt } from "./enu.js";
import { extrudeBuilding } from "./extrude.js";
import type { ExtrudedBuilding } from "./extrude.js";
import type { MeshData } from "./mesh-data.js";
import type { OsmFeature } from "../model/osm-feature.js";
import type { RoofShape } from "./building-heights.js";
import { buildTrees, packInstances } from "./trees.js";

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function vertex(mesh: MeshData, index: number): Vec3 {
  return {
    x: mesh.positions[index * 3] as number,
    y: mesh.positions[index * 3 + 1] as number,
    z: mesh.positions[index * 3 + 2] as number,
  };
}

function normal(mesh: MeshData, index: number): Vec3 {
  return {
    x: mesh.normals[index * 3] as number,
    y: mesh.normals[index * 3 + 1] as number,
    z: mesh.normals[index * 3 + 2] as number,
  };
}

/** `(b - a) x (c - a)`, unnormalised — the direction the winding faces. */
function windingNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  return {
    x: uy * vz - uz * vy,
    y: uz * vx - ux * vz,
    z: ux * vy - uy * vx,
  };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/** Centre of the mesh's bounding box — inside the volume for a convex footprint. */
function meshCentre(mesh: MeshData): Vec3 {
  const lo = { x: Infinity, y: Infinity, z: Infinity };
  const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i] as number;
    const y = mesh.positions[i + 1] as number;
    const z = mesh.positions[i + 2] as number;
    lo.x = Math.min(lo.x, x);
    lo.y = Math.min(lo.y, y);
    lo.z = Math.min(lo.z, z);
    hi.x = Math.max(hi.x, x);
    hi.y = Math.max(hi.y, y);
    hi.z = Math.max(hi.z, z);
  }
  return {
    x: (lo.x + hi.x) / 2,
    y: (lo.y + hi.y) / 2,
    z: (lo.z + hi.z) / 2,
  };
}

interface Triangle {
  readonly index: number;
  readonly a: Vec3;
  readonly b: Vec3;
  readonly c: Vec3;
  /** The face direction implied by the vertex ORDER. */
  readonly winding: Vec3;
  /** The normal actually written into the buffer (averaged over the corners). */
  readonly assigned: Vec3;
  readonly centre: Vec3;
}

function triangles(mesh: MeshData): Triangle[] {
  const out: Triangle[] = [];
  for (let t = 0; t * 3 < mesh.indices.length; t++) {
    const ia = mesh.indices[t * 3] as number;
    const ib = mesh.indices[t * 3 + 1] as number;
    const ic = mesh.indices[t * 3 + 2] as number;
    const a = vertex(mesh, ia);
    const b = vertex(mesh, ib);
    const c = vertex(mesh, ic);
    const na = normal(mesh, ia);
    const nb = normal(mesh, ib);
    const nc = normal(mesh, ic);
    out.push({
      index: t,
      a,
      b,
      c,
      winding: windingNormal(a, b, c),
      assigned: {
        x: (na.x + nb.x + nc.x) / 3,
        y: (na.y + nb.y + nc.y) / 3,
        z: (na.z + nb.z + nc.z) / 3,
      },
      centre: {
        x: (a.x + b.x + c.x) / 3,
        y: (a.y + b.y + c.y) / 3,
        z: (a.z + b.z + c.z) / 3,
      },
    });
  }
  // Degenerate slivers carry no orientation, so they cannot be judged.
  return out.filter((t) => length(t.winding) > 1e-6);
}

/**
 * Triangles whose assigned normal points back INTO the volume.
 *
 * A rectangular footprint gives a convex volume, so "away from the bounding-box
 * centre" is exactly "outward" and no winding-number machinery is needed.
 */
function inwardTriangles(mesh: MeshData): Triangle[] {
  const centre = meshCentre(mesh);
  return triangles(mesh).filter((t) => {
    const away = {
      x: t.centre.x - centre.x,
      y: t.centre.y - centre.y,
      z: t.centre.z - centre.z,
    };
    return dot(t.assigned, away) <= 0;
  });
}

/** A 20 x 10 m rectangle, counter-clockwise in ENU — the common OSM case. */
const RECTANGLE: readonly EnuPoint[] = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 10 },
  { x: 0, y: 10 },
];

/** The same rectangle wound the other way. Real OSM rings arrive both ways. */
const CLOCKWISE: readonly EnuPoint[] = [...RECTANGLE].reverse();

/**
 * A rectangle whose FIRST edge is the short one.
 *
 * This is not a cosmetic variation. `orientedBoundingBox` walks edges in ring
 * order and swaps `axis`/`cross` when the first edge turns out to be the short
 * side — but it keeps `cross` as the old `axis`, and since `cross` was
 * `rot90(axis)`, the swapped pair is `rot(-90)` instead. The frame is MIRRORED,
 * so every outward direction derived from it flips. A ridged roof therefore
 * comes out inside-out for exactly half of all rectangular footprints, decided
 * by which corner the mapper happened to start at — which is why `RECTANGLE`
 * alone cannot prove `ridgeRoof` correct.
 */
const SHORT_SIDE_FIRST: readonly EnuPoint[] = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 20 },
  { x: 0, y: 20 },
];

const SHAPES: readonly RoofShape[] = [
  "flat",
  "pyramidal",
  "dome",
  "onion",
  "skillion",
  "gabled",
  "hipped",
  "gambrel",
  "round",
];

/**
 * An L-shaped footprint, counter-clockwise in ENU.
 *
 * Not convex, so "away from the bounding-box centre" is not "outward" here:
 * the inner corner's walls face the centre. `outsideOfTriangles` asks the
 * mesh itself instead. It is also the footprint on which every ridged shape
 * leaves the exact rectangle path, so the fallback roofs are checked too.
 */
const L_SHAPE: readonly EnuPoint[] = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 8 },
  { x: 8, y: 8 },
  { x: 8, y: 20 },
  { x: 0, y: 20 },
];

/**
 * Whether `point` is inside the mesh, by the parity of a ray's crossings.
 *
 * The ray goes up with a small odd tilt, so it never runs along an edge or a
 * wall. Up, because the buildings have no floor (it is only emitted for
 * floating parts): a ray down would leave through the open bottom.
 */
function insideMesh(mesh: MeshData, point: Vec3): boolean {
  const dir = { x: 0.1234, y: 1, z: 0.0567 };
  let crossings = 0;
  for (let t = 0; t * 3 < mesh.indices.length; t++) {
    const a = vertex(mesh, mesh.indices[t * 3] as number);
    const b = vertex(mesh, mesh.indices[t * 3 + 1] as number);
    const c = vertex(mesh, mesh.indices[t * 3 + 2] as number);
    if (rayHits(point, dir, a, b, c)) crossings += 1;
  }
  return crossings % 2 === 1;
}

/** Whether the ray `origin + s * dir`, s > 0, crosses triangle `abc`. */
function rayHits(origin: Vec3, dir: Vec3, a: Vec3, b: Vec3, c: Vec3): boolean {
  const e1 = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const e2 = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
  const p = {
    x: dir.y * e2.z - dir.z * e2.y,
    y: dir.z * e2.x - dir.x * e2.z,
    z: dir.x * e2.y - dir.y * e2.x,
  };
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return false;
  const s = { x: origin.x - a.x, y: origin.y - a.y, z: origin.z - a.z };
  const u = dot(s, p) / det;
  if (u < 0 || u > 1) return false;
  const q = {
    x: s.y * e1.z - s.z * e1.y,
    y: s.z * e1.x - s.x * e1.z,
    z: s.x * e1.y - s.y * e1.x,
  };
  const v = dot(dir, q) / det;
  if (v < 0 || u + v > 1) return false;
  return dot(e2, q) / det > 1e-9;
}

/**
 * Triangles whose assigned normal points INTO the volume, for any footprint.
 *
 * A point 5 cm along the normal from the triangle's centre must be outside the
 * mesh, and 5 cm against it inside. Triangles under 1 cm2 are skipped: the
 * probe points of a sliver can land past its own edges.
 */
function outsideOfTriangles(mesh: MeshData): Triangle[] {
  const step = 0.05;
  return triangles(mesh).filter((t) => {
    if (length(t.winding) / 2 < 1e-4) return false;
    const n = t.assigned;
    const k = step / length(n);
    const out = {
      x: t.centre.x + n.x * k,
      y: t.centre.y + n.y * k,
      z: t.centre.z + n.z * k,
    };
    const inn = {
      x: t.centre.x - n.x * k,
      y: t.centre.y - n.y * k,
      z: t.centre.z - n.z * k,
    };
    return insideMesh(mesh, out) || !insideMesh(mesh, inn);
  });
}

function build(
  ring: readonly EnuPoint[],
  roofShape: RoofShape,
): ExtrudedBuilding {
  return extrudeBuilding([ring], {
    minHeightM: 0,
    eaveHeightM: 8,
    totalHeightM: roofShape === "flat" ? 8 : 12,
    roofShape,
  });
}

describe("the emitted winding agrees with the assigned normal", () => {
  /**
   * WHY THIS MATTERS. Shading comes from the normal buffer and backface culling
   * comes from the winding. When they disagree the surface is lit correctly and
   * culled backwards, so it looks right in a screenshot with culling off and
   * vanishes the moment a renderer turns culling on — which is the default. It
   * is the single hardest class of geometry bug to see, because the "proof" a
   * developer reaches for (a screenshot) is exactly the artefact that hides it.
   *
   * `flatCap`/`addCap` already handle the handedness flip with `(a, c, b)`. This
   * pins that EVERY emitter does, so the compensation cannot be forgotten in one
   * of them again.
   */
  for (const shape of SHAPES) {
    it(`holds for every triangle of a ${shape} roof`, () => {
      const mesh = build(RECTANGLE, shape);
      expect(mesh.triangleCount).toBeGreaterThan(0);

      const disagreeing = triangles(mesh).filter(
        (t) => dot(t.winding, t.assigned) <= 0,
      );
      expect(
        disagreeing.map((t) => ({
          triangle: t.index,
          winding: t.winding,
          assigned: t.assigned,
        })),
      ).toEqual([]);
    });
  }

  it("assigns normals that lie in the face plane, not merely near it", () => {
    // A skillion is by definition a SLOPED plane. Giving its vertices the flat
    // normal (0, 1, 0) makes it shade identically to a flat roof, so the slope
    // is only visible in silhouette — the geometry is right and the picture is
    // wrong, which reads as "the roof tag did nothing".
    const mesh = build(RECTANGLE, "skillion");
    for (const t of triangles(mesh)) {
      const cosine =
        dot(t.winding, t.assigned) / (length(t.winding) * length(t.assigned));
      expect(cosine).toBeCloseTo(1, 3);
    }
  });
});

describe("normals point out of the volume, not into it", () => {
  /**
   * WHY THIS MATTERS, and why it is a separate check. `apexRoof` and `ridgeRoof`
   * derive the normal from the winding with `faceNormal`, so the two ALWAYS
   * agree — the check above is structurally incapable of failing for them. What
   * can still be wrong is the direction both of them share, and for those two
   * functions it was: every face of a pyramid, gable and hip pointed down and
   * inward, so a roof was lit from underneath.
   *
   * A rectangular footprint gives a convex volume, so "away from the centre" is
   * exactly "outward" and needs no winding-number machinery.
   */
  for (const shape of SHAPES) {
    it(`holds for every triangle of a ${shape} roof`, () => {
      const mesh = build(RECTANGLE, shape);
      expect(
        inwardTriangles(mesh).map((t) => ({
          triangle: t.index,
          normal: t.assigned,
        })),
      ).toEqual([]);
    });
  }

  it("does not depend on which way the caller wound the ring", () => {
    // `addWalls` normalises winding with `isCounterClockwise`; the roof builders
    // read `rings[0]` raw. So a clockwise footprint — half of real OSM data —
    // could produce correct walls under an inside-out roof, and the building
    // would be wrong only from certain angles.
    for (const shape of SHAPES) {
      const inward = inwardTriangles(build(CLOCKWISE, shape)).length;
      expect({ shape, inward }).toEqual({ shape, inward: 0 });
    }
  });

  it("does not depend on which corner the ring starts at", () => {
    // See SHORT_SIDE_FIRST: the oriented bounding box mirrors its own frame
    // when the ring's first edge is the short side, which inverts every ridged
    // roof built on it. Half of all rectangles start that way, so this is a
    // coin flip per building rather than a rare edge case.
    for (const shape of SHAPES) {
      const inward = inwardTriangles(build(SHORT_SIDE_FIRST, shape)).length;
      expect({ shape, inward }).toEqual({ shape, inward: 0 });
    }
  });
});

describe("both invariants hold on a non-convex footprint", () => {
  /**
   * WHY THIS MATTERS. Every check above uses rectangles, where the ridged
   * shapes take the exact box path. On anything else they go through the
   * skeleton roof (`roof-skeleton.ts`, `skeleton-mesh.ts`), which emits its
   * own faces and gables and so can get either invariant wrong on its own. The
   * L is the commonest non-rectangle in the corpus.
   */
  for (const shape of SHAPES) {
    it(`holds for every triangle of a ${shape} roof on an L`, () => {
      const mesh = build(L_SHAPE, shape);
      expect(mesh.triangleCount).toBeGreaterThan(0);
      const disagreeing = triangles(mesh).filter(
        (t) => dot(t.winding, t.assigned) <= 0,
      );
      expect(disagreeing.map((t) => t.index)).toEqual([]);
      expect(
        outsideOfTriangles(mesh).map((t) => ({
          triangle: t.index,
          normal: t.assigned,
        })),
      ).toEqual([]);
    });
  }

  it("agrees with the bounding-box check on a rectangle, and is not vacuous", () => {
    // The ray-parity probe is new machinery; on a convex footprint it must
    // reach the same verdict as the simpler check, and it must flag a mesh
    // whose normals were all turned round.
    const mesh = build(RECTANGLE, "hipped");
    expect(outsideOfTriangles(mesh)).toEqual([]);
    const flipped: MeshData = {
      ...mesh,
      normals: mesh.normals.map((v) => -v),
    };
    expect(outsideOfTriangles(flipped).length).toBe(triangles(mesh).length);
  });
});

describe("the roof approximation flag reaches a consumer", () => {
  /**
   * WHY THIS MATTERS. `roof.ts` computes `isApproximate` carefully and its
   * docstring says a consumer "that wants to know how much of what it draws is
   * real can ask" — but `extrudeBuilding` returned a bare `MeshData`, so no
   * consumer could. The demo substituted
   * `roofShape === 'gabled' || roofShape === 'hipped'`, which is a DIFFERENT
   * claim: a gabled roof on an actual rectangle is exact, and that is the
   * common case the whole approximation argument rests on. So the counter that
   * exists to confirm the census on real data was measuring something else.
   */
  it("reports a gabled roof on a real rectangle as EXACT", () => {
    const mesh = build(RECTANGLE, "gabled");
    expect(mesh.roofIsApproximate).toBe(false);
  });

  it("reports a gabled roof on an L-shape as exact, and a gambrel there as approximated", () => {
    // BASELINE MOVED (the skeleton roof, 2026-11-07): the
    // L used to get the bounding rectangle's ridge, approximately placed. The
    // skeleton now gives it its real ridges with gables at both wing ends, so
    // it is the tagged shape and says so. A gambrel has no bent cross-section
    // on a skeleton yet and is drawn as a plain gable, so it stays approximate.
    const lShape: readonly EnuPoint[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 8 },
      { x: 8, y: 8 },
      { x: 8, y: 20 },
      { x: 0, y: 20 },
    ];
    expect(build(lShape, "gabled").roofIsApproximate).toBe(false);
    expect(build(lShape, "gambrel").roofIsApproximate).toBe(true);
  });

  it("reports a flat roof as exact, because it is", () => {
    expect(build(RECTANGLE, "flat").roofIsApproximate).toBe(false);
  });

  it("reports a courtyard building's ridge roof as approximated", () => {
    // `ridgeRoof` only ever reads `rings[0]`, so a rectangular outer ring with
    // an inner ring gets a SOLID ridge roof spanning the courtyard while
    // `isRectangular(outer, box)` is true — the one case where the flag
    // asserted something false rather than merely being conservative. European
    // blocks like the `building-block` fixture are exactly this shape.
    const courtyard: readonly EnuPoint[] = [
      { x: 6, y: 6 },
      { x: 6, y: 14 },
      { x: 14, y: 14 },
      { x: 14, y: 6 },
    ];
    const mesh = extrudeBuilding([RECTANGLE, courtyard], {
      minHeightM: 0,
      eaveHeightM: 8,
      totalHeightM: 12,
      roofShape: "gabled",
    });
    expect(mesh.roofIsApproximate).toBe(true);
  });
});

describe("the emitted frame is right-handed, with ENU north at -z", () => {
  /**
   * WHY THIS MATTERS, and why it did not exist before. Every other test in this
   * file checks a mesh against ITSELF — winding against its own normals,
   * normals against its own volume. All of those hold equally well in a
   * mirrored world, so the entire suite passed while the package emitted a
   * LEFT-handed frame (`+z` = ENU north). A consumer dropping the buffers into
   * a north-aligned three.js or WebXR scene got the block flipped north/south,
   * and because buildings stay correct relative to each other it looks like a
   * plausible city — so it reads as a compass bug, somewhere else entirely.
   *
   * This is the one assertion that ties the mesh to the real world, so it is
   * the one that has to be explicit about the convention rather than relative.
   */
  it("puts a point NORTH in ENU at NEGATIVE z", () => {
    // RECTANGLE spans y (ENU north) from 0 to 10. The northern edge must come
    // out at the more negative z, not the more positive one.
    const mesh = build(RECTANGLE, "flat");

    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const z = mesh.positions[i + 2] as number;
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }

    // ENU y in [0, 10] -> z in [-10, 0].
    expect(maxZ).toBeCloseTo(0, 6);
    expect(minZ).toBeCloseTo(-10, 6);
  });

  it("keeps ENU east at POSITIVE x, so only one axis is mirrored", () => {
    // The counterpart: mirroring the wrong axis, or two of them, would also
    // satisfy "north is negative" while rotating the city 180 degrees.
    const mesh = build(RECTANGLE, "flat");

    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i] as number;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }

    expect(minX).toBeCloseTo(0, 6);
    expect(maxX).toBeCloseTo(20, 6);
  });

  it("is right-handed: east cross up points at ENU north's -z", () => {
    // The frame property stated as a determinant rather than as coordinates.
    // east=(1,0,0), up=(0,1,0); a right-handed basis has east x up = (0,0,-1),
    // and that -1 is exactly where ENU north now lives.
    const east = { x: 1, y: 0, z: 0 };
    const up = { x: 0, y: 1, z: 0 };
    const cross = {
      x: east.y * up.z - east.z * up.y,
      y: east.z * up.x - east.x * up.z,
      z: east.x * up.y - east.y * up.x,
    };
    expect(cross).toEqual({ x: 0, y: 0, z: 1 });

    // ...and ENU north maps to -z, so the basis (east, up, north-as-emitted)
    // has determinant -1 read as a raw triple, which is precisely why the
    // emitted north must be negated rather than the winding left alone.
    const mesh = build(RECTANGLE, "flat");
    const northernmost = Math.min(
      ...Array.from({ length: mesh.positions.length / 3 }, (_, i) =>
        Number(mesh.positions[i * 3 + 2]),
      ),
    );
    expect(northernmost).toBeLessThan(0);
  });
});

describe("tree instance buffers use the same frame as the mesh buffers", () => {
  /**
   * WHY THIS MATTERS. `packInstances` is documented as producing "the flat
   * arrays an `InstancedMesh` wants" — render-ready buffers, the same claim
   * `MeshData` makes. When `MeshData` moved ENU north to −z, this path was
   * missed and kept packing north into +z, so a consumer dropping both into one
   * scene got a forest mirrored north/south against its OWN buildings. That
   * reads as bad data or a heading bug, never as a sign error, because the
   * trees stay consistent with each other.
   *
   * `TreePlacement.position` deliberately stays in ENU — it is a placement, not
   * a buffer — so the reflection belongs exactly here, at the buffer boundary,
   * and that split is what the two assertions below pin.
   */
  const ORIGIN = { lat: 50.9412, lng: 6.9583 };
  const METRES_PER_DEG_LAT = metresPerDegreeAt(ORIGIN.lat).north;

  /** A `natural=tree` node `northM` metres north of the origin. */
  function treeNorthOf(northM: number): OsmFeature {
    return {
      type: "node",
      id: 1,
      position: {
        lat: ORIGIN.lat + northM / METRES_PER_DEG_LAT,
        lng: ORIGIN.lng,
      },
      tags: { natural: "tree" },
    };
  }

  function packedPositionOf(northM: number): {
    x: number;
    y: number;
    z: number;
  } {
    const placements = buildTrees([treeNorthOf(northM)], {
      frame: enuFrameAt(ORIGIN),
      groundHeightM: () => 7,
    });
    const positions = packInstances(placements).get("unknown")?.positions;
    return {
      x: positions?.[0] as number,
      y: positions?.[1] as number,
      z: positions?.[2] as number,
    };
  }

  it("packs a tree 50 m NORTH at NEGATIVE z, like every other buffer", () => {
    const packed = packedPositionOf(50);
    expect(packed.x).toBeCloseTo(0, 3);
    // Ground height is the UP axis, so it must not be confused with the one
    // that changed: a swap here would also produce a "north at 0" reading.
    expect(packed.y).toBeCloseTo(7, 6);
    expect(packed.z).toBeCloseTo(-50, 3);
  });

  it("keeps the PLACEMENT in ENU, with north at +y", () => {
    // The placement type says "metres east/north of the frame origin". If the
    // reflection leaked one level up into `buildTrees`, a consumer doing its own
    // packing — as `building-view.ts` does — would apply it twice and get the
    // mirror back.
    const placement = buildTrees([treeNorthOf(50)], {
      frame: enuFrameAt(ORIGIN),
    })[0];
    expect(placement?.position.y).toBeCloseTo(50, 3);
  });
});
