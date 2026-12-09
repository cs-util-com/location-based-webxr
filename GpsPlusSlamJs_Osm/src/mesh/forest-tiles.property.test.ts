import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import type { Bbox } from "../spatial/clip.js";
import { enuFrameAt, signedArea2, type EnuPoint } from "./enu.js";
import { FOREST_TREE_WORDS, decodeForestTree } from "./forest-tile-pack.js";
import {
  buildForestTile,
  forestTileBounds,
  forestTileCentre,
  forestTileKey,
  forestTileTransform,
  forestTreeLatLng,
  inventForestTrees,
  type ForestTile,
  type ForestTileOptions,
} from "./forest-tiles.js";

/**
 * WHY THESE PROPERTIES MATTER. A forest tile is generated alone, in a
 * worker, and drawn beside tiles generated at other times, through a scene
 * frame that moves as the user walks. Each property guards a visible fault:
 * a seam where two tiles disagree (a gap, a doubled tree, a wood that changes
 * its mind at a tile edge), a tile whose bytes depend on the order the
 * features arrived in (a cached tile that no longer matches a fresh one), a
 * tree drawn centimetres to decimetres off its ground after a re-anchor, and
 * a density option that does not deliver the trees it names.
 *
 * Arbitraries draw integers and map them (a bounded `fc.double` is not the
 * bound it reads as). Each run builds real tiles, so run counts are small.
 */
const ALL_LOADED = { has: () => true };

let nextId = 1;
const way = (tags: Record<string, string>, geometry: LatLng[]): OsmFeature => ({
  type: "way",
  id: nextId++,
  tags,
  geometry,
});

/** A closed star polygon around `centre` (metres in `centre`'s frame). */
function star(
  centre: LatLng,
  radiusM: number,
  spikes: readonly number[],
): LatLng[] {
  const frame = enuFrameAt(centre);
  const ring = spikes.map((r, k) => {
    const a = (2 * Math.PI * k) / spikes.length;
    return frame.toLatLng({
      x: radiusM * r * Math.cos(a),
      y: radiusM * r * Math.sin(a),
    });
  });
  return [...ring, ring[0]!];
}

const spikesArb = fc.array(
  fc.integer({ min: 60, max: 100 }).map((n) => n / 100),
  { minLength: 5, maxLength: 12 },
);

/** Positions of a box in its centre's frame. */
function boxAround(centre: LatLng, halfX: number, halfY: number): Bbox {
  const frame = enuFrameAt(centre);
  const sw = frame.toLatLng({ x: -halfX, y: -halfY });
  const ne = frame.toLatLng({ x: halfX, y: halfY });
  return { south: sw.lat, west: sw.lng, north: ne.lat, east: ne.lng };
}

function tileOf(
  key: string,
  features: readonly OsmFeature[],
  options: ForestTileOptions = {},
): ForestTile {
  const result = buildForestTile(
    key,
    { features, heightAt: () => 0, loadedCells: ALL_LOADED },
    options,
  );
  if (result.status !== "ok") throw new Error(`${key}: ${result.status}`);
  return result.tile;
}

/** The keys of every tile a box touches. */
function tilesOver(box: Bbox): string[] {
  const [, x0, y0] = forestTileKey(box.north, box.west).split("/").map(Number);
  const [, x1, y1] = forestTileKey(box.south, box.east).split("/").map(Number);
  const keys: string[] = [];
  for (let x = x0!; x <= x1!; x++) {
    for (let y = y0!; y <= y1!; y++) keys.push(`16/${x}/${y}`);
  }
  return keys;
}

/** Every point of `a` matched to its own point of `b` within `tolM`. */
function matchesInto(
  a: readonly EnuPoint[],
  b: readonly EnuPoint[],
  tolM: number,
): boolean {
  const cells = new Map<string, number[]>();
  b.forEach((p, k) => {
    const id = `${Math.floor(p.x)}:${Math.floor(p.y)}`;
    cells.set(id, [...(cells.get(id) ?? []), k]);
  });
  const used = new Set<number>();
  return a.every((p) => {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list =
          cells.get(`${Math.floor(p.x) + i}:${Math.floor(p.y) + j}`) ?? [];
        const k = list.find(
          (k) =>
            !used.has(k) && Math.hypot(b[k]!.x - p.x, b[k]!.y - p.y) <= tolM,
        );
        if (k !== undefined) {
          used.add(k);
          return true;
        }
      }
    }
    return false;
  });
}

/** A scene with every source near `centre`. */
function sceneAround(
  centre: LatLng,
  spikes: readonly number[],
  leaf: string,
): OsmFeature[] {
  const frame = enuFrameAt(centre);
  const p = (x: number, y: number) => frame.toLatLng({ x, y });
  return [
    way({ landuse: "forest", leaf_type: leaf }, star(centre, 420, spikes)),
    way({ landuse: "orchard" }, star(p(-150, 120), 70, spikes)),
    way({ natural: "tree_row" }, [p(-400, -60), p(380, -40), p(390, 300)]),
    way({ highway: "secondary", width: "7" }, [p(-500, 30), p(500, -10)]),
    way({ building: "house" }, [
      p(60, 60),
      p(90, 60),
      p(90, 85),
      p(60, 85),
      p(60, 60),
    ]),
    {
      type: "node",
      id: nextId++,
      tags: { natural: "tree" },
      position: p(0, -48),
    },
    // A second wood over part of the first, of the other leaf type: an
    // overlapped cell is planted once, by the wood whose key sorts first.
    way(
      {
        landuse: "forest",
        leaf_type: leaf === "needleleaved" ? "broadleaved" : "needleleaved",
      },
      star(p(160, -120), 260, spikes),
    ),
  ];
}

const placeArb = fc.record({
  lat: fc.integer({ min: -600_000, max: 600_000 }).map((n) => n / 10_000),
  lng: fc.integer({ min: -1_790_000, max: 1_790_000 }).map((n) => n / 10_000),
});

describe("forest tile seams", () => {
  it("tiles over a window together hold exactly the window's own generation", () => {
    fc.assert(
      fc.property(
        placeArb,
        spikesArb,
        fc.constantFrom("mixed", "needleleaved", ""),
        fc.integer({ min: 150, max: 450 }),
        (centre, spikes, leaf, halfM) => {
          const features = sceneAround(centre, spikes, leaf);
          const window = boxAround(centre, halfM, halfM * 0.8);
          const inWindow = (at: LatLng) =>
            at.lat >= window.south &&
            at.lat < window.north &&
            at.lng >= window.west &&
            at.lng < window.east;
          const frame = enuFrameAt(centre);
          // A stored tree may sit up to a centimetre from where it was
          // owned, so one sharp line would keep a tree on one side and drop
          // its twin on the other. Each side's trees 2 cm inside the edge
          // must each match their own tree anywhere on the other side.
          const inner = (p: EnuPoint) =>
            Math.abs(p.x) < halfM - 0.02 && Math.abs(p.y) < halfM * 0.8 - 0.02;
          const whole = inventForestTrees(features, {
            box: window,
            owns: inWindow,
          }).map((t) => frame.toEnu(t.at));
          const fromTiles: EnuPoint[] = [];
          for (const key of tilesOver(window)) {
            const tile = tileOf(key, features);
            const n = tile.words.length / FOREST_TREE_WORDS;
            for (let k = 0; k < n; k++) {
              fromTiles.push(frame.toEnu(forestTreeLatLng(tile, k)));
            }
          }
          expect(whole.filter(inner).length).toBeGreaterThan(0);
          expect(matchesInto(whole.filter(inner), fromTiles, 0.01)).toBe(true);
          expect(matchesInto(fromTiles.filter(inner), whole, 0.01)).toBe(true);
        },
      ),
      { numRuns: 12 },
    );
  });
});

describe("forest tile determinism", () => {
  it("gives identical bytes whatever order the features arrive in, repeats included", () => {
    fc.assert(
      fc.property(
        placeArb,
        spikesArb,
        fc.integer({ min: 0, max: 1000 }),
        (centre, spikes, seed) => {
          const features = sceneAround(centre, spikes, "mixed");
          const key = forestTileKey(centre.lat, centre.lng);
          const shuffled = [...features, features[0]!, features[2]!]
            .map((f, k) => ({ f, s: (k * 7919 + seed * 104729) % 1009 }))
            .sort((a, b) => a.s - b.s)
            .map(({ f }) => f);
          const a = tileOf(key, features);
          const b = tileOf(key, shuffled);
          expect(b.words).toEqual(a.words);
          expect(b.counts).toEqual(a.counts);
        },
      ),
      { numRuns: 15 },
    );
  });
});

describe("forest tile frame independence", () => {
  it("decodes every tree to within 1 cm of its position in any frame up to 5 km away, 0-70 deg", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 700_000 }).map((n) => n / 10_000),
        fc.integer({ min: -1_790_000, max: 1_790_000 }).map((n) => n / 10_000),
        fc.integer({ min: 0, max: 5000 }),
        fc.integer({ min: 0, max: 3599 }).map((n) => (n * Math.PI) / 1800),
        (lat, lng, distM, bearing) => {
          const key = forestTileKey(lat, lng);
          const centre = forestTileCentre(key);
          const features = [
            way({ landuse: "forest" }, star(centre, 250, [1, 1, 1, 1, 1, 1])),
          ];
          const tile = tileOf(key, features);
          const frame = enuFrameAt(
            enuFrameAt(centre).toLatLng({
              x: distM * Math.cos(bearing),
              y: distM * Math.sin(bearing),
            }),
          );
          const t = forestTileTransform(key, frame);
          const n = tile.words.length / FOREST_TREE_WORDS;
          expect(n).toBeGreaterThan(0);
          for (let k = 0; k < n; k++) {
            const tree = decodeForestTree(tile.words, k);
            const direct = frame.toEnu(forestTreeLatLng(tile, k));
            const x = tree.x * t.xScale + t.offsetX;
            const y = tree.y + t.offsetY;
            expect(Math.hypot(x - direct.x, y - direct.y)).toBeLessThan(0.01);
          }
        },
      ),
      { numRuns: 20 },
    );
  });
});

describe("forest tile density", () => {
  /** A star's area, m2. */
  const areaOf = (ring: readonly LatLng[]) => {
    const frame = enuFrameAt(ring[0]!);
    return Math.abs(signedArea2(ring.map((p) => frame.toEnu(p)))) / 2;
  };

  it("delivers each wood density within 10 % on star woods above 5 ha", () => {
    fc.assert(
      fc.property(
        placeArb,
        spikesArb,
        fc.integer({ min: 160, max: 300 }),
        fc.constantFrom(30, 60, 120),
        (centre, spikes, radiusM, woodDensityPerHa) => {
          const ring = star(centre, radiusM, spikes);
          const area = areaOf(ring);
          fc.pre(area > 50_000);
          const trees = inventForestTrees(
            [way({ natural: "wood" }, ring)],
            {
              box: boxAround(centre, radiusM + 10, radiusM + 10),
              owns: () => true,
            },
            { woodDensityPerHa },
          );
          const perHa = (trees.length / area) * 10_000;
          expect(perHa / woodDensityPerHa).toBeGreaterThan(0.9);
          expect(perHa / woodDensityPerHa).toBeLessThan(1.1);
        },
      ),
      { numRuns: 30 },
    );
  });

  it("keeps orchards at their spacing and rows at theirs, whatever the wood density", () => {
    fc.assert(
      fc.property(placeArb, spikesArb, (centre, spikes) => {
        const features = sceneAround(centre, spikes, "mixed");
        const box = boxAround(centre, 700, 700);
        const count = (woodDensityPerHa: number, source: string) =>
          inventForestTrees(
            features,
            { box, owns: () => true },
            {
              woodDensityPerHa,
            },
          ).filter((t) => t.source === source).length;
        const orchard = star(
          enuFrameAt(centre).toLatLng({ x: -150, y: 120 }),
          70,
          spikes,
        );
        for (const density of [30, 120]) {
          expect(count(density, "orchard")).toBe(count(60, "orchard"));
          expect(count(density, "row")).toBe(count(60, "row"));
        }
        // 6 m spacing is 278 trees per hectare.
        const perHa = (count(60, "orchard") / areaOf(orchard)) * 10_000;
        expect(perHa).toBeGreaterThan(278 * 0.8);
        expect(perHa).toBeLessThan(278 * 1.2);
      }),
      { numRuns: 15 },
    );
  });
});

describe("forest tile bounds", () => {
  it("owns a tree by the tile that contains its point", () => {
    fc.assert(
      fc.property(placeArb, spikesArb, (centre, spikes) => {
        const key = forestTileKey(centre.lat, centre.lng);
        const tile = tileOf(key, sceneAround(centre, spikes, "mixed"));
        const b = forestTileBounds(key);
        const n = tile.words.length / FOREST_TREE_WORDS;
        for (let k = 0; k < n; k++) {
          const at = forestTreeLatLng(tile, k);
          // Quantisation moves a tree by at most half a centimetre.
          expect(at.lat).toBeGreaterThan(b.south - 1e-7);
          expect(at.lat).toBeLessThan(b.north + 1e-7);
          expect(at.lng).toBeGreaterThan(b.west - 1e-7);
          expect(at.lng).toBeLessThan(b.east + 1e-7);
        }
      }),
      { numRuns: 15 },
    );
  });

  // Two copies of one element that differ (an edit between two fetches)
  // must resolve to the same copy whatever the order, also among three
  // copies at mixed versions: the pick has to be a total order.
  it("gives identical bytes whatever order edited copies of one element arrive in", () => {
    const versionArb = fc.oneof(
      fc.constant(undefined),
      fc.integer({ min: 1, max: 3 }),
    );
    fc.assert(
      fc.property(
        placeArb,
        spikesArb,
        fc.tuple(versionArb, versionArb, versionArb),
        fc.integer({ min: 0, max: 1000 }),
        (centre, spikes, versions, seed) => {
          const features = sceneAround(centre, spikes, "mixed");
          const wood = features[0]!;
          const copies = [
            { ...wood, tags: { ...wood.tags, leaf_type: "needleleaved" } },
            { ...wood, tags: { ...wood.tags, leaf_type: "broadleaved" } },
            wood,
          ].map((f, k) =>
            versions[k] === undefined ? f : { ...f, version: versions[k] },
          );
          const all = [...features.slice(1), ...copies];
          const order = (s: number) =>
            all
              .map((f, k) => ({ f, s: (k * 7919 + s * 104729) % 1009 }))
              .sort((a, b) => a.s - b.s)
              .map(({ f }) => f);
          const key = forestTileKey(centre.lat, centre.lng);
          const a = tileOf(key, all);
          const b = tileOf(key, order(seed));
          const c = tileOf(key, [...all].reverse());
          expect(b.words).toEqual(a.words);
          expect(c.words).toEqual(a.words);
          expect(c.counts).toEqual(a.counts);
        },
      ),
      { numRuns: 15 },
    );
  });
});
