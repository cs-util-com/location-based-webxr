import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { containsPoint } from "../spatial/point-in-ring.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt, type EnuPoint } from "./enu.js";
import {
  longestEdgeIndex,
  meadowTone,
  parcelAt,
  parcelLayout,
} from "./field-parcels.js";
import {
  buildGroundTint,
  DEFAULT_FIELD_BOUNDARY_RGB,
  DEFAULT_FIELD_TONES_RGB,
  DEFAULT_GROUND_RGB,
  DEFAULT_LAND_USE_RGB,
  DEFAULT_MEADOW_TONES_RGB,
  GROUND_CLASS_NAMES,
  GROUND_CLASS_TIERS,
  GROUND_TINT_PALETTE_LENGTH,
  type GroundClass,
} from "./ground-tint.js";

const centre = { lat: 47.0, lng: 8.0 };
const frame = enuFrameAt(centre);
const PER_DEGREE = metresPerDegreeAt(47);
const M_LAT = 1 / PER_DEGREE.north;
const M_LNG = 1 / PER_DEGREE.east;
/** No multiple of a texel: there, rounding decides whether a row is added. */
const HALF = 39.9;
const window = {
  south: centre.lat - HALF * M_LAT,
  west: centre.lng - HALF * M_LNG,
  north: centre.lat + HALF * M_LAT,
  east: centre.lng + HALF * M_LNG,
};
const options = {
  frame,
  window,
  texelM: 2,
  ground: DEFAULT_GROUND_RGB,
  landUse: DEFAULT_LAND_USE_RGB,
  fieldTones: DEFAULT_FIELD_TONES_RGB,
  meadowTones: DEFAULT_MEADOW_TONES_RGB,
  fieldBoundary: DEFAULT_FIELD_BOUNDARY_RGB,
};
/** All four corners of a window far wider than any test field. */
const WIDE: readonly EnuPoint[] = [
  { x: -1e4, y: -1e4 },
  { x: 1e4, y: 1e4 },
  { x: -1e4, y: 1e4 },
  { x: 1e4, y: -1e4 },
];
const tagsOf: Partial<Record<GroundClass, Record<string, string>>> = {
  farmland: { landuse: "farmland" },
  meadow: { landuse: "meadow" },
  residential: { landuse: "residential" },
  park: { leisure: "park" },
  water: { natural: "water" },
  pitch: { leisure: "pitch" },
};
/** The classes the class-fill oracle draws: no parcels among them. */
const CLASSES: GroundClass[] = ["residential", "park", "water", "pitch"];

/** A random simple-or-not polygon: a star around a centre, vertices in metres. */
const polygon = fc
  .record({
    cx: fc.double({ min: -60, max: 60, noNaN: true }),
    cy: fc.double({ min: -60, max: 60, noNaN: true }),
    radii: fc.array(fc.double({ min: 3, max: 50, noNaN: true }), {
      minLength: 3,
      maxLength: 9,
    }),
    cls: fc.constantFrom(...CLASSES),
  })
  .map(({ cx, cy, radii, cls }) => ({
    cls,
    ring: radii.map((r, i) => {
      const a = (2 * Math.PI * i) / radii.length;
      return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
    }),
  }));

function toFeature(
  id: number,
  p: { cls: GroundClass; ring: { x: number; y: number }[] },
): OsmFeature {
  const geometry = [...p.ring, p.ring[0] ?? { x: 0, y: 0 }].map((q) => ({
    lat: centre.lat + q.y * M_LAT,
    lng: centre.lng + q.x * M_LNG,
  }));
  return { type: "way", id, tags: tagsOf[p.cls] ?? {}, geometry };
}

function area(ring: readonly EnuPoint[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i] as EnuPoint;
    const q = ring[(i + 1) % ring.length] as EnuPoint;
    s += p.x * q.y - q.x * p.y;
  }
  return Math.abs(s) / 2;
}

describe("buildGroundTint, properties", () => {
  // Subtracting the span from its far end can round the left crossing
  // onto the first texel centre at (1, 1) and paint it.
  it("leaves the texel just west of a vertex bare in both windings", () => {
    const local = enuFrameAt({ lat: 0, lng: 0 });
    const ring = [
      { x: 1 + Number.EPSILON, y: 1 },
      { x: 0, y: 0 },
      { x: 95.72, y: 2 },
      { x: 1 + Number.EPSILON, y: 1 },
    ].map(local.toLatLng);
    for (const geometry of [ring, [...ring].reverse()]) {
      const tint = buildGroundTint(
        [{ type: "way", id: 1, tags: { natural: "water" }, geometry }],
        {
          ...options,
          frame: local,
          window: { west: 0, south: 0, east: 0.0001, north: 0.0001 },
        },
      );
      expect(tint.classes[0]).toBe(0);
    }
  });

  // WHY: the scanline fill is the code most likely to be subtly wrong (edge
  // rows, the half-open rule, row order). A separate point-in-ring test
  // at every texel centre, with the same priority rule (tier, then larger
  // first, then key), must agree everywhere except on a texel centre lying
  // within a hair of an edge, where either answer is right.
  it("matches a point-in-ring oracle at every texel centre", () => {
    fc.assert(
      fc.property(
        fc.array(polygon, { minLength: 1, maxLength: 5 }),
        (polys) => {
          const features = polys.map((p, i) => toFeature(i + 1, p));
          const tint = buildGroundTint(features, options);
          const rings = features.map((f) =>
            (
              f as unknown as { geometry: { lat: number; lng: number }[] }
            ).geometry
              .slice(0, -1)
              .map((g) => frame.toEnu(g)),
          );
          const order = polys
            .map((p, i) => ({ i, cls: p.cls, a: area(rings[i] ?? []) }))
            .sort(
              (u, v) =>
                (GROUND_CLASS_TIERS.get(u.cls) ?? 0) -
                  (GROUND_CLASS_TIERS.get(v.cls) ?? 0) ||
                v.a - u.a ||
                (`way/${u.i + 1}` < `way/${v.i + 1}` ? -1 : 1),
            );
          let disagreements = 0;
          for (let r = 0; r < tint.height; r++) {
            for (let c = 0; c < tint.width; c++) {
              const x = tint.originX + (c + 0.5) * tint.texelM;
              const y = tint.originY + (r + 0.5) * tint.texelM;
              let want = 0;
              for (const o of order) {
                if (containsPoint(rings[o.i] ?? [], { x, y })) {
                  want = GROUND_CLASS_NAMES.indexOf(o.cls) + 1;
                }
              }
              if (tint.classes[r * tint.width + c] !== want) disagreements++;
            }
          }
          // A degenerate texel centre exactly on an edge is ambiguous; random
          // doubles make that vanishingly rare, so allow none.
          expect(disagreements).toBe(0);
        },
      ),
      { numRuns: 60 },
    );
  });

  // WHY: Overpass returns features in an order nobody controls; the ground
  // must not change with it.
  it("is invariant under input permutation", () => {
    fc.assert(
      fc.property(
        fc.array(polygon, { minLength: 2, maxLength: 5 }),
        fc.integer({ min: 1, max: 1000 }),
        (polys, seed) => {
          const features = polys.map((p, i) => toFeature(i + 1, p));
          const shuffled = [...features].sort(
            (a, b) => ((a.id * seed) % 97) - ((b.id * seed) % 97),
          );
          expect(buildGroundTint(shuffled, options).classes).toEqual(
            buildGroundTint(features, options).classes,
          );
        },
      ),
      { numRuns: 40 },
    );
  });

  // WHY: polygons reach far outside the window; the raster holds exactly the
  // window, and its painted share can never exceed it.
  it("covers exactly the window and nothing outside it", () => {
    fc.assert(
      fc.property(
        fc.array(polygon, { minLength: 1, maxLength: 5 }),
        (polys) => {
          const tint = buildGroundTint(
            polys.map((p, i) => toFeature(i + 1, p)),
            options,
          );
          expect(tint.classes.length).toBe(tint.width * tint.height);
          expect(tint.width * tint.texelM).toBeGreaterThanOrEqual(
            2 * HALF - 1e-6,
          );
          expect(tint.width * tint.texelM).toBeLessThan(2 * HALF + tint.texelM);
          const sum = Object.values(tint.shares).reduce((a, b) => a + b, 0);
          expect(sum).toBeLessThanOrEqual(1 + 1e-12);
        },
      ),
      { numRuns: 40 },
    );
  });
});

/** A random rotated rectangle of farmland, meadow or a plain class. */
const field = fc
  .record({
    cx: fc.double({ min: -50, max: 50, noNaN: true }),
    cy: fc.double({ min: -50, max: 50, noNaN: true }),
    w: fc.double({ min: 10, max: 400, noNaN: true }),
    h: fc.double({ min: 10, max: 300, noNaN: true }),
    angle: fc.double({ min: 0, max: Math.PI, noNaN: true }),
    cls: fc.constantFrom<GroundClass>("farmland", "farmland", "meadow", "park"),
  })
  .map(({ cx, cy, w, h, angle, cls }) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return {
      cls,
      ring: [
        [-w / 2, -h / 2],
        [w / 2, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ].map(([u = 0, v = 0]) => ({
        x: cx + u * c - v * s,
        y: cy + u * s + v * c,
      })),
    };
  });

/** Whether (x, y) is in the band of half width w around segment a-b. */
function inBand(a: EnuPoint, b: EnuPoint, w: number, x: number, y: number) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length > 0)) return false;
  const dx = (b.x - a.x) / length;
  const dy = (b.y - a.y) / length;
  const t = (x - a.x) * dx + (y - a.y) * dy;
  const s = (y - a.y) * dx - (x - a.x) * dy;
  return t >= -w && t < length + w && s >= -w && s < w;
}

const FIELD_TONES = GROUND_CLASS_NAMES.length + 1;
const FIELD_EDGE = FIELD_TONES + 14;
const MEADOW_EDGE = FIELD_TONES + 15;

/** One generated field as the oracle sees it, in paint order. */
interface OracleField {
  cls: GroundClass;
  ring: EnuPoint[];
  layout: ReturnType<typeof parcelLayout>;
  meadow: number;
}

/** Whether (x, y) is in the outline band of any edge of `ring`. */
function onOutline(
  ring: readonly EnuPoint[],
  hw: number,
  x: number,
  y: number,
) {
  const n = ring.length;
  for (let k = 0; k < n; k++) {
    if (inBand(ring[k] as EnuPoint, ring[(k + 1) % n] as EnuPoint, hw, x, y)) {
      return true;
    }
  }
  return false;
}

/** What one field paints at (x, y): its fill inside, then its outline. */
function paintOf(
  o: OracleField,
  hw: number,
  x: number,
  y: number,
  under: number,
) {
  let want = under;
  if (containsPoint(o.ring, { x, y })) {
    if (o.cls === "meadow") want = o.meadow;
    else if (o.cls === "farmland" && o.layout !== undefined) {
      const hit = parcelAt(o.layout, x, y, hw);
      want = hit.onEdge ? FIELD_EDGE : FIELD_TONES + hit.tone;
    } else want = GROUND_CLASS_NAMES.indexOf(o.cls) + 1;
  }
  if (
    (o.cls === "farmland" || o.cls === "meadow") &&
    onOutline(o.ring, hw, x, y)
  ) {
    want = o.cls === "farmland" ? FIELD_EDGE : MEADOW_EDGE;
  }
  return want;
}

/**
 * The cut axis the build takes for a ring in the test frame: its longest
 * edge in a frame anchored at its first vertex (the build's rule, not
 * `parcelLayout`'s default, which measures in the frame it is given).
 */
function axisEdgeOf(ring: readonly EnuPoint[]): number {
  const first = ring[0];
  if (first === undefined) return 0;
  const local = enuFrameAt(frame.toLatLng(first));
  return longestEdgeIndex(ring.map((p) => local.toEnu(frame.toLatLng(p))));
}

/** The corners of a square of side `side` m centred on (cx, cy), turned by `angle`. */
function squareRing(cx: number, cy: number, side: number, angle: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    [-side / 2, -side / 2],
    [side / 2, -side / 2],
    [side / 2, side / 2],
    [-side / 2, side / 2],
  ].map(([u = 0, v = 0]) => ({ x: cx + u * c - v * s, y: cy + u * s + v * c }));
}

/** `toFeature`, placed through the frame's own conversion instead. */
function toFeatureExact(
  id: number,
  p: { cls: GroundClass; ring: { x: number; y: number }[] },
): OsmFeature {
  const geometry = [...p.ring, p.ring[0] ?? { x: 0, y: 0 }].map((q) =>
    frame.toLatLng(q),
  );
  return { type: "way", id, tags: tagsOf[p.cls] ?? {}, geometry };
}

/**
 * How many texel centres of the tint of `features` (the fields `polys`)
 * differ from an independent evaluation: point in ring, the parcel cut
 * looked up afresh with `parcelAt`, the outline band tested directly, the
 * fields in the build's priority order.
 */
function parcelOracleDisagreements(
  polys: readonly { cls: GroundClass }[],
  features: readonly OsmFeature[],
): number {
  const tint = buildGroundTint(features, options);
  const hw = tint.texelM / 2;
  const rings = features.map((f) =>
    (f as unknown as { geometry: { lat: number; lng: number }[] }).geometry
      .slice(0, -1)
      .map((g) => frame.toEnu(g)),
  );
  const order = polys
    .map((p, i) => ({ i, cls: p.cls, a: area(rings[i] ?? []) }))
    .sort(
      (u, v) =>
        (GROUND_CLASS_TIERS.get(u.cls) ?? 0) -
          (GROUND_CLASS_TIERS.get(v.cls) ?? 0) ||
        v.a - u.a ||
        (`way/${u.i + 1}` < `way/${v.i + 1}` ? -1 : 1),
    )
    .map((o) => ({
      ...o,
      ring: rings[o.i] ?? [],
      layout: parcelLayout(
        `way/${o.i + 1}`,
        0,
        rings[o.i] ?? [],
        WIDE,
        axisEdgeOf(rings[o.i] ?? []),
      ),
      meadow: FIELD_TONES + 10 + meadowTone(`way/${o.i + 1}`, 0),
    }));
  let disagreements = 0;
  for (let r = 0; r < tint.height; r++) {
    for (let c = 0; c < tint.width; c++) {
      const x = tint.originX + (c + 0.5) * tint.texelM;
      const y = tint.originY + (r + 0.5) * tint.texelM;
      let want = 0;
      for (const o of order) want = paintOf(o, hw, x, y, want);
      if (tint.classes[r * tint.width + c] !== want) disagreements++;
    }
  }
  expect(tint.palette).toHaveLength(GROUND_TINT_PALETTE_LENGTH);
  return disagreements;
}

describe("buildGroundTint with parcels, properties", () => {
  // Why this test matters: the parcels are painted by span (u and v stepped
  // along a row) inside the scanline fill, and outlined by a separate band
  // fill, each in paint order. An independent evaluation at every texel
  // centre (point in ring, the parcel cut looked up afresh, the band tested
  // directly, entries in the same priority order) must agree everywhere,
  // for fields at any angle and size, overlapping or not.
  // These seeds put the outline of a field just outside the window on a texel row.
  it.each([{}, { seed: -1936950659 }, { seed: -1508076896 }])(
    "matches an independent evaluation of the parcel rule at every texel centre %j",
    (params) => {
      fc.assert(
        fc.property(
          fc.array(field, { minLength: 1, maxLength: 4 }),
          (polys) => {
            const features = polys.map((p, i) => toFeature(i + 1, p));
            expect(parcelOracleDisagreements(polys, features)).toBe(0);
          },
        ),
        { numRuns: 60, ...params },
      );
    },
  );

  // The field misses the window by centimetres, but its metre-wide
  // outer half of the outline still reaches the last row of centres.
  it.each([0.1, 0.2])(
    "paints an outline from %d m beyond the window",
    (gap) => {
      const north = frame.toEnu({ lat: window.north, lng: centre.lng }).y;
      const feature = toFeatureExact(1, {
        cls: "farmland",
        ring: squareRing(0, north + gap + 5, 10, 0),
      });
      const tint = buildGroundTint([feature], options);
      const lastRow = (tint.height - 1) * tint.width;
      expect(tint.classes[lastRow + Math.floor(tint.width / 2)]).toBe(
        FIELD_EDGE,
      );
    },
  );

  // Why this test matters: the oracle must pick a field's cut axis by the
  // same rule as the build (the longest edge in a frame anchored at the
  // ring's first vertex), or an exact square, whose two edge pairs differ
  // only by the frames' rounding and scale, can be cut along perpendicular
  // axes by the two and the property above fails on a correct build. Squares
  // placed through the frame's own conversion hit that case at these angles;
  // the random fields above, placed with slightly different degree sizes,
  // almost never do.
  it.each([10, 23, 37, 52, 67, 81])(
    "agrees with the oracle on exact squares at %d degrees",
    (degrees) => {
      const angle = (degrees * Math.PI) / 180;
      const polys = [
        { cls: "farmland" as const, ring: squareRing(4, 3, 120, angle) },
        { cls: "farmland" as const, ring: squareRing(-30, -25, 10, angle) },
      ];
      const features = polys.map((p, i) => toFeatureExact(i + 1, p));
      expect(parcelOracleDisagreements(polys, features)).toBe(0);
    },
  );

  // Why this test matters: the parcels hang off feature keys and their own
  // frames, so the order Overpass returns the fields in must not move a
  // single parcel or boundary.
  it("is invariant under input permutation", () => {
    fc.assert(
      fc.property(
        fc.array(field, { minLength: 2, maxLength: 4 }),
        fc.integer({ min: 1, max: 1000 }),
        (polys, seed) => {
          const features = polys.map((p, i) => toFeature(i + 1, p));
          const shuffled = [...features].sort(
            (a, b) => ((a.id * seed) % 97) - ((b.id * seed) % 97),
          );
          expect(buildGroundTint(shuffled, options).classes).toEqual(
            buildGroundTint(features, options).classes,
          );
        },
      ),
      { numRuns: 30 },
    );
  });

  // Why this test matters: a tour app builds a window per area and frames
  // differ; a field seen from two windows with frames 5 km apart must show
  // the same parcels in the overlap, or tiles would seam. The frames differ
  // in scale by about 8e-4 (one cos(lat) per frame), so a texel within a few
  // metres of an edge may fall either side and is left out.
  it("cuts a field the same in overlapping windows with frames 5 km apart", () => {
    const { compared, differ } = overlapDiffer([
      { x: -700, y: -500 },
      { x: 650, y: -420 },
      { x: 600, y: 520 },
      { x: -640, y: 480 },
    ]);
    expect(compared).toBeGreaterThan(5000);
    expect(differ).toBe(0);
  });

  // Why this test matters: a near-square field's two longest edges differ by
  // less than the 8e-4 scale between two frames 5 km apart, so an axis
  // chosen by lengths in the build frame turns 90 degrees from one window to
  // the next and every parcel in the overlap changes. Here the east-west
  // edges are 0.40 m longer than the north-south ones in this frame (1000.10
  // against 999.70 m), but 0.45 m shorter in the far one (999.26 against
  // 999.71 m).
  it("cuts a near-square field the same in overlapping windows with frames 5 km apart", () => {
    const { compared, differ } = overlapDiffer([
      { x: -500, y: -499.85 },
      { x: 500.1, y: -499.85 },
      { x: 500.1, y: 499.85 },
      { x: -500, y: 499.85 },
    ]);
    expect(compared).toBeGreaterThan(5000);
    expect(differ).toBe(0);
  });
});

/**
 * Of the texels in the overlap of two windows whose frames lie 5 km apart,
 * how many the farmland `ring` (ENU metres in the test frame) paints
 * differently, and how many were compared (texels within 4 m of a parcel
 * edge are left out: the frames differ in scale by about 8e-4).
 */
function overlapDiffer(ring: EnuPoint[]): { compared: number; differ: number } {
  const far = enuFrameAt({ lat: centre.lat + 5000 * M_LAT, lng: centre.lng });
  const big = toFeature(1, { cls: "farmland", ring });
  const box = (x0: number, y0: number, x1: number, y1: number) => ({
    south: centre.lat + y0 * M_LAT,
    west: centre.lng + x0 * M_LNG,
    north: centre.lat + y1 * M_LAT,
    east: centre.lng + x1 * M_LNG,
  });
  const a = buildGroundTint([big], {
    ...options,
    window: box(-600, -400, 200, 300),
  });
  const b = buildGroundTint([big], {
    ...options,
    frame: far,
    window: box(-100, -300, 550, 450),
  });
  const outer = (
    big as unknown as { geometry: { lat: number; lng: number }[] }
  ).geometry
    .slice(0, -1)
    .map((g) => frame.toEnu(g));
  const layout = parcelLayout("way/1", 0, outer, WIDE, axisEdgeOf(outer));
  if (layout === undefined) throw new Error("no layout");
  let compared = 0;
  let differ = 0;
  for (let r = 0; r < a.height; r++) {
    for (let c = 0; c < a.width; c++) {
      const p = {
        x: a.originX + (c + 0.5) * a.texelM,
        y: a.originY + (r + 0.5) * a.texelM,
      };
      if (p.x < -90 || p.x > 190 || p.y < -290 || p.y > 290) continue;
      if (parcelAt(layout, p.x, p.y, 4).onEdge) continue;
      const q = far.toEnu(frame.toLatLng(p));
      const bc = Math.floor((q.x - b.originX) / b.texelM);
      const br = Math.floor((q.y - b.originY) / b.texelM);
      compared++;
      if (a.classes[r * a.width + c] !== b.classes[br * b.width + bc]) {
        differ++;
      }
    }
  }
  return { compared, differ };
}
