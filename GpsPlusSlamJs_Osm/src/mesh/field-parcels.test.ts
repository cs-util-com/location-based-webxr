import { describe, expect, it } from "vitest";

import { rgbToLab } from "./cielab.js";
import type { EnuPoint } from "./enu.js";
import {
  deriveFieldBoundary,
  deriveFieldTones,
  deriveMeadowTones,
  FIELD_TONE_COUNT,
  longestEdgeIndex,
  MEADOW_TONE_COUNT,
  meadowTone,
  paintParcelSpan,
  parcelAt,
  parcelLayout,
  type ParcelLayout,
} from "./field-parcels.js";
import { DEFAULT_LAND_USE_RGB } from "./ground-tint.js";

/** A rectangle w x h metres, its first edge (the longest) along `angle`. */
function rect(w: number, h: number, angle = 0, x = 0, y = 0): EnuPoint[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map(([u = 0, v = 0]) => ({ x: x + u * c - v * s, y: y + u * s + v * c }));
}

/** A window (four ENU corners) around a box. */
function box(x0: number, y0: number, x1: number, y1: number): EnuPoint[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
    { x: x1, y: y0 },
  ];
}

const WIDE = box(-2000, -2000, 2000, 2000);

function diffs(edges: Float64Array, from = 0, to = edges.length): number[] {
  const out: number[] = [];
  for (let i = from + 1; i < to; i++) {
    out.push((edges[i] as number) - (edges[i - 1] as number));
  }
  return out;
}

function layoutOf(ring: EnuPoint[], key = "way/1"): ParcelLayout {
  const layout = parcelLayout(key, 0, ring, WIDE);
  if (layout === undefined) throw new Error("no layout");
  return layout;
}

describe("parcelLayout", () => {
  // Why this test matters: the look is strips 30 to 120 m wide cut
  // perpendicular to the field's longest edge, each cut into parcels 120 to
  // 440 m long; a strip or parcel out of range is a different look, and a
  // table that stops short of the field leaves a corner untoned.
  it("cuts a rectangle into strips along its longest edge", () => {
    const layout = layoutOf(rect(900, 500));
    expect(layout.ux).toBeCloseTo(1, 12);
    expect(layout.uy).toBeCloseTo(0, 12);
    expect(layout.ax).toBe(0);
    expect(layout.ay).toBe(0);
    const strips = layout.stripEdges;
    expect(strips[0]).toBeLessThanOrEqual(0);
    expect(strips[strips.length - 1]).toBeGreaterThanOrEqual(900);
    for (const w of diffs(strips)) {
      expect(w).toBeGreaterThanOrEqual(30);
      expect(w).toBeLessThan(120);
    }
    for (let s = 0; s + 1 < strips.length; s++) {
      const first = (layout.parcelStart[s] as number) + s;
      const last = (layout.parcelStart[s + 1] as number) + s;
      // v runs from 0 to 500 here, across the field.
      expect(layout.parcelEdges[first]).toBeLessThanOrEqual(0);
      expect(layout.parcelEdges[last]).toBeGreaterThanOrEqual(500);
      for (const l of diffs(layout.parcelEdges, first, last + 1)) {
        expect(l).toBeGreaterThanOrEqual(120);
        expect(l).toBeLessThan(440);
      }
    }
  });

  // Why this test matters: a field drawn at any angle must be cut along its
  // own longest edge, not along the map's east axis; a field rotated 30
  // degrees must cut into the same parcels, rotated.
  it("cuts a rotated field the same way in its own frame", () => {
    const angle = Math.PI / 6;
    const flat = layoutOf(rect(900, 500));
    const turned = layoutOf(rect(900, 500, angle));
    expect(turned.ux).toBeCloseTo(Math.cos(angle), 12);
    expect(turned.uy).toBeCloseTo(Math.sin(angle), 12);
    expect([...turned.stripEdges]).toEqual([...flat.stripEdges]);
    expect([...turned.tones]).toEqual([...flat.tones]);
    // A point inside, in the field frame, lands in the same parcel.
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (const [u, v] of [
      [100, 50],
      [450, 250],
      [880, 480],
    ] as const) {
      const a = parcelAt(flat, u, v, 0);
      const b = parcelAt(turned, u * c - v * s, u * s + v * c, 0);
      expect(b.parcel).toBe(a.parcel);
      expect(b.tone).toBe(a.tone);
    }
  });

  // Why this test matters: a field across two build windows must cut and tone
  // identically in both, or a seam shows where the windows meet; the window
  // may only decide how much of the cut is tabled.
  it("cuts the same way whatever the window", () => {
    const ring = rect(1500, 900, 0.4, -300, -200);
    const whole = layoutOf(ring);
    const part = parcelLayout("way/1", 0, ring, box(0, 0, 400, 400));
    expect(part).toBeDefined();
    for (let x = 5; x < 400; x += 37) {
      for (let y = 5; y < 400; y += 41) {
        const a = parcelAt(whole, x, y, 3);
        const b = parcelAt(part as ParcelLayout, x, y, 3);
        expect(b.tone).toBe(a.tone);
        expect(b.onEdge).toBe(a.onEdge);
      }
    }
  });

  // Why this test matters: a field wholly outside the window, or a ring too
  // short to have an edge, must cost nothing and paint nothing.
  it("has no layout outside the window or for a degenerate ring", () => {
    expect(parcelLayout("k", 0, rect(100, 100), box(500, 500, 600, 600))).toBe(
      undefined,
    );
    expect(parcelLayout("k", 0, rect(100, 100).slice(0, 2), WIDE)).toBe(
      undefined,
    );
  });

  // Why this test matters: two fields side by side must not share a cut; the
  // tones come from the feature key and the polygon index, so a different key
  // or a second polygon of one multipolygon cuts differently.
  it("cuts by key and polygon index", () => {
    const ring = rect(900, 500);
    const a = layoutOf(ring, "way/1");
    const b = layoutOf(ring, "way/2");
    const c = parcelLayout("way/1", 1, ring, WIDE) as ParcelLayout;
    expect([...a.stripEdges]).not.toEqual([...b.stripEdges]);
    expect([...a.stripEdges]).not.toEqual([...c.stripEdges]);
  });

  // Why this test matters: the parcel ends must be staggered from strip to
  // strip. A v at which every strip has a parcel edge is one straight
  // boundary across the whole field; through an anchor that is not on the
  // longest edge it runs through the middle of the field.
  it("staggers the parcel edges so no edge crosses every strip", () => {
    const fields: EnuPoint[][] = [
      [
        { x: 0, y: 0 },
        { x: 300, y: 100 },
        { x: 400, y: 1000 },
        { x: -100, y: 900 },
      ],
      rect(900, 500),
      rect(600, 1500, 0.4, 50, -30),
    ];
    for (const [i, ring] of fields.entries()) {
      const layout = layoutOf(ring, `way/${i + 7}`);
      const strips = layout.stripEdges.length - 1;
      expect(strips).toBeGreaterThan(2);
      let shared: number[] | undefined;
      for (let s = 0; s < strips; s++) {
        const first = (layout.parcelStart[s] as number) + s;
        const last = (layout.parcelStart[s + 1] as number) + s;
        const edges = [...layout.parcelEdges.subarray(first, last + 1)];
        shared =
          shared === undefined
            ? edges
            : shared.filter((v) => edges.some((e) => Math.abs(e - v) < 1e-9));
      }
      expect(shared).toEqual([]);
    }
  });

  // Why this test matters: opposite sides of a rectangle are equally long,
  // and in floating point either may come out a hair longer depending on
  // where the frame's origin lies; if the pick followed that hair, the axis
  // would reverse, and every strip index and tone with it, when only the
  // frame moved.
  it("keeps the axis of equal longest edges wherever the frame lies", () => {
    const at = layoutOf(rect(900, 500, 0.4));
    for (const [x, y] of [
      [1000, 1000],
      [-1500.3, 512.9],
      [700.7, -1300],
    ] as const) {
      const moved = layoutOf(rect(900, 500, 0.4, x, y));
      expect(moved.ux).toBeCloseTo(at.ux, 9);
      expect(moved.uy).toBeCloseTo(at.uy, 9);
    }
  });

  // Why this test matters: the caller may pick the axis edge in a frame of
  // the field's own (so a build frame's scale cannot turn it); the cut must
  // then run along that edge, not the one longest in the build frame.
  it("cuts along the edge the caller names", () => {
    const layout = parcelLayout("way/1", 0, rect(900, 500), WIDE, 1);
    expect(layout?.ux).toBeCloseTo(0, 12);
    expect(layout?.uy).toBeCloseTo(1, 12);
  });
});

describe("longestEdgeIndex", () => {
  // Why this test matters: the pick must ignore differences of rounding size
  // (the first edge wins) yet still take an edge that is really longer.
  it("takes the first edge within rounding of the longest", () => {
    const ring = (top: number): EnuPoint[] => [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: top, y: 50 },
      { x: 0, y: 50 },
    ];
    expect(longestEdgeIndex(ring(100 + 1e-11))).toBe(0);
    expect(longestEdgeIndex(ring(100 + 1e-4))).toBe(2);
    expect(longestEdgeIndex(rect(50, 100))).toBe(1);
  });
});

describe("parcel tones", () => {
  // Why this test matters: every one of the ten tones must show up about as
  // often as the others, or the fields read as one or two colours with a
  // rare odd one; a weak hash mix would show here first.
  it("spreads parcels evenly over the field tones", () => {
    const counts = new Array<number>(FIELD_TONE_COUNT).fill(0);
    for (let k = 0; k < 400; k++) {
      for (const t of layoutOf(rect(900, 900), `way/${k}`).tones) {
        counts[t] = (counts[t] ?? 0) + 1;
      }
    }
    const total = counts.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(10_000);
    for (const n of counts) {
      expect(Math.abs(n / total - 1 / FIELD_TONE_COUNT)).toBeLessThan(0.015);
    }
  });

  // Why this test matters: the same, for the meadow tones, one per polygon.
  it("spreads meadows evenly over the meadow tones", () => {
    const counts = new Array<number>(MEADOW_TONE_COUNT).fill(0);
    for (let k = 0; k < 8000; k++) {
      const t = meadowTone(`way/${k}`, 0);
      expect(t).toBe(meadowTone(`way/${k}`, 0));
      counts[t] = (counts[t] ?? 0) + 1;
    }
    for (const n of counts) {
      expect(Math.abs(n / 8000 - 1 / MEADOW_TONE_COUNT)).toBeLessThan(0.02);
    }
  });
});

describe("parcelAt and paintParcelSpan", () => {
  // Why this test matters: the span painter keeps its strip and parcel
  // across texels instead of looking each up; if it kept them too long,
  // parcels would shear across a long row. Each painted byte must be the one
  // the direct lookup gives at that texel centre.
  it("paints a span exactly as the lookup at each texel centre", () => {
    const layout = layoutOf(rect(1500, 900, 0.7, -500, -300));
    const count = 800;
    const out = new Uint8Array(count);
    const step = 2.34;
    const x0 = -400.5;
    const y = 151.25;
    paintParcelSpan(out, 0, 0, count - 1, x0, y, step, layout, 26, 40, 1.17);
    for (let i = 0; i < count; i++) {
      const hit = parcelAt(layout, x0 + (i + 0.5) * step, y, 1.17);
      expect(out[i]).toBe(hit.onEdge ? 40 : 26 + hit.tone);
    }
  });

  // Why this test matters: a texel on a strip or parcel edge band draws the
  // boundary, and the band is the half-width either side of the edge, not
  // more; a band offset to one side would double or vanish a line.
  it("marks exactly the points within the half width of an edge", () => {
    const layout = layoutOf(rect(900, 500));
    const e = layout.stripEdges[2] as number;
    // A v at least 5 m from every parcel edge of strips 1 and 2 (strips are
    // 30 m or more, so 10 m off the strip edge is clear of the others).
    let v = 0;
    while (
      parcelAt(layout, e - 10, v, 5).onEdge ||
      parcelAt(layout, e + 10, v, 5).onEdge
    ) {
      v += 1;
    }
    expect(v).toBeLessThan(500);
    expect(parcelAt(layout, e - 1.4, v, 1.5).onEdge).toBe(true);
    expect(parcelAt(layout, e + 1.4, v, 1.5).onEdge).toBe(true);
    expect(parcelAt(layout, e - 1.6, v, 1.5).onEdge).toBe(false);
    expect(parcelAt(layout, e + 1.6, v, 1.5).onEdge).toBe(false);
  });

  // Why this test matters: a point beyond the tabled range takes the nearest
  // piece, but it is only on that piece's edge when it lies in the edge's
  // band; a one-sided test would mark every point beyond the table as edge,
  // and the span painter, keeping the same pieces, would agree with it.
  it("marks no edge beyond the tabled range outside the edge bands", () => {
    const layout = layoutOf(rect(900, 500));
    const lo = layout.stripEdges[0] as number;
    const hi = layout.stripEdges[layout.stripEdges.length - 1] as number;
    expect(parcelAt(layout, lo - 1000, -5000, 1.5).onEdge).toBe(false);
    expect(parcelAt(layout, hi + 1000, 5000, 1.5).onEdge).toBe(false);
    // The bands themselves stay half-open: [edge - hw, edge + hw).
    expect(parcelAt(layout, lo - 1.5, -5000, 1.5).onEdge).toBe(true);
    expect(parcelAt(layout, hi + 1.5, 5000, 1.5).onEdge).toBe(false);
    expect(parcelAt(layout, hi + 1.4, 5000, 1.5).onEdge).toBe(true);
    const out = new Uint8Array(10);
    paintParcelSpan(out, 0, 0, 9, lo - 1000, -5000, 2, layout, 26, 40, 1.5);
    expect([...out].includes(40)).toBe(false);
  });
});

describe("derived tones", () => {
  const chroma = (rgb: number): number => {
    const { a, b } = rgbToLab(rgb);
    return Math.hypot(a, b);
  };
  const farmland = DEFAULT_LAND_USE_RGB.get("farmland") as number;
  const meadow = DEFAULT_LAND_USE_RGB.get("meadow") as number;

  // Why this test matters: a scheme that names only its farmland colour gets
  // parcels in that colour, lighter and darker; a tone that left the hue, or
  // turned louder than the land-use chroma cap of 45, would make the fields
  // the loudest thing on the map.
  it("varies lightness only, under the chroma cap", () => {
    const tones = deriveFieldTones(farmland);
    expect(tones).toHaveLength(FIELD_TONE_COUNT);
    const ls = tones.map((t) => rgbToLab(t).l);
    for (let i = 1; i < ls.length; i++) {
      expect(ls[i]).toBeGreaterThan(ls[i - 1] as number);
    }
    const base = rgbToLab(farmland);
    expect((ls[0] as number) - base.l).toBeCloseTo(-6, 0);
    expect((ls[ls.length - 1] as number) - base.l).toBeCloseTo(6, 0);
    for (const t of [...tones, ...deriveMeadowTones(meadow)]) {
      expect(chroma(t)).toBeLessThan(45);
    }
    expect(deriveMeadowTones(meadow)).toHaveLength(MEADOW_TONE_COUNT);
  });

  // Why this test matters: the boundary must read as a darker line of the
  // field's own colour, not a black outline.
  it("derives a boundary 9 L* darker than the farmland", () => {
    const b = rgbToLab(deriveFieldBoundary(farmland));
    expect(b.l - rgbToLab(farmland).l).toBeCloseTo(-9, 0);
    expect(chroma(deriveFieldBoundary(farmland))).toBeLessThan(45);
  });
});
