import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { CORPUS_SITES } from "../places/sites.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { buildingObjects } from "../three/city-objects.js";
import {
  buildBuildings,
  solidBuildingFootprints,
  type BuildingVolume,
} from "./buildings.js";
import { resolveHeights } from "./building-heights.js";
import { buildCity } from "./city.js";
import { ENU_METRES_PER_DEG_LAT, enuFrameAt } from "./enu.js";

/**
 * A tower must not be drawn as its top alone, floating over the roofs.
 *
 * WHY THIS FILE EXISTS. On a skyline a block with a clean lower edge and sky
 * under it is the loudest thing a wrong building can do. Each way a build
 * could produce one is settled here: the outline hidden by parts that all
 * start high up, a lower part that is missing, refused or shorter than the
 * block above it, and a tower split over two chunks. The other half matters as
 * much: a bridge, a canopy, an arch and a cornice have air under them on
 * purpose and must keep it.
 */

const FRAME = enuFrameAt({ lat: 0, lng: 0 });
const DEG_PER_METRE = 1 / ENU_METRES_PER_DEG_LAT;
const WINDOW = { south: -0.05, west: -0.05, north: 0.05, east: 0.05 };

type Box = readonly [west: number, south: number, east: number, north: number];
type Tags = Record<string, string>;

function box(id: number, tags: Tags, [w, s, e, n]: Box): OsmFeature {
  const ring: [number, number][] = [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ];
  return {
    type: "way",
    id,
    tags,
    geometry: ring.map(([east, north]) => ({
      lat: north * DEG_PER_METRE,
      lng: east * DEG_PER_METRE,
    })),
  };
}

const part = (
  id: number,
  minHeight: number,
  height: number,
  where: Box,
  tags: Tags = {},
): OsmFeature =>
  box(
    id,
    {
      "building:part": "yes",
      height: String(height),
      ...(minHeight > 0 ? { min_height: String(minHeight) } : {}),
      ...tags,
    },
    where,
  );

/** The lowest vertex of each drawn volume, metres over the ground, by key. */
function bases(features: readonly OsmFeature[]): Record<string, number> {
  return basesOf(buildBuildings(features, { frame: FRAME }));
}

function basesOf(volumes: readonly BuildingVolume[]): Record<string, number> {
  return Object.fromEntries(
    volumes.map((v) => {
      let low = Infinity;
      for (let i = 1; i < v.mesh.positions.length; i += 3) {
        low = Math.min(low, v.mesh.positions[i] as number);
      }
      return [v.feature, Math.round(low * 100) / 100];
    }),
  );
}

const PLOT: Box = [0, 0, 40, 40];
const OUTLINE = box(1, { building: "office", height: "200" }, PLOT);

describe("an outline hidden by parts of which none reaches the ground", () => {
  // Why these tests matter: the outline is hidden when its parts cover 90 % of
  // it IN PLAN. A mapper who models only the crown and leaves the shaft to the
  // outline covers it completely, so the shaft was drawn by nobody.
  it("draws the tower down to the ground", () => {
    expect(bases([OUTLINE, part(2, 150, 200, PLOT)])).toEqual({ "way/2": 0 });
  });

  it("does so for a shaft of several blocks and leaves what stands on them", () => {
    const drawn = bases([
      OUTLINE,
      part(2, 150, 200, [0, 0, 20, 40]),
      part(3, 120, 180, [20, 0, 40, 40]),
      part(4, 200, 220, [5, 5, 15, 35], { "roof:shape": "pyramidal" }),
    ]);
    expect(drawn).toEqual({ "way/2": 0, "way/3": 0, "way/4": 200 });
  });

  it("leaves a crown wider than its shaft on the shaft", () => {
    // Past the shaft's edge the crown sees the street, and drawing it down
    // there would put the whole tower in a wider box.
    const drawn = bases([
      OUTLINE,
      part(2, 50, 190, [2, 2, 38, 38]),
      part(3, 190, 200, PLOT),
    ]);
    expect(drawn).toEqual({ "way/2": 0, "way/3": 190 });
  });

  it("is not fooled by a low part that does not reach the block", () => {
    // An entrance canopy at the foot reaches the ground and holds nothing up.
    const drawn = bases([
      OUTLINE,
      part(2, 150, 200, [0, 0, 40, 38]),
      part(3, 0, 4, [0, 38, 40, 40]),
    ]);
    expect(drawn).toEqual({ "way/2": 0, "way/3": 0 });
  });

  it("does the same for a man_made=tower area hidden by its parts", () => {
    const drawn = bases([
      box(1, { man_made: "tower", height: "200" }, PLOT),
      part(2, 150, 200, PLOT),
    ]);
    expect(drawn).toEqual({ "way/2": 0 });
  });
});

describe("a block whose lower part is not there", () => {
  // Why these tests matter: a lower part can be missing from the data, held by
  // another map cell, refused as geometry, or shorter than the block above it
  // because its height is only a guess from its storeys. Every one leaves the
  // same picture, with or without the outline.
  it("reaches the ground without an outline", () => {
    expect(bases([part(2, 150, 200, PLOT)])).toEqual({ "way/2": 0 });
  });

  it("reaches the ground when the lower part cannot be built", () => {
    const broken: OsmFeature = {
      type: "way",
      id: 3,
      tags: { "building:part": "yes", height: "150" },
      geometry: [
        { lat: 0, lng: 0 },
        { lat: 0, lng: 40 * DEG_PER_METRE },
      ],
    };
    const drawn = bases([OUTLINE, broken, part(2, 150, 200, PLOT)]);
    expect(drawn).toEqual({ "way/2": 0 });
  });

  it("reaches the roof below it, not through it, when that is too low", () => {
    // 40 storeys at the 3 m default are 120 m, and the block starts at 160.
    const shaft = box(
      3,
      { "building:part": "yes", "building:levels": "40" },
      PLOT,
    );
    const drawn = bases([OUTLINE, shaft, part(2, 160, 200, PLOT)]);
    expect(drawn).toEqual({ "way/3": 0, "way/2": 120 });
  });

  it.each([
    [2.9, 0.4, 52.9],
    [3.1, 0.4, 50],
    [2.9, 0.6, 0],
  ])(
    "calls %d m of height and %d m of plan between two volumes: base %d",
    (up, aside, base) => {
      // Where contact ends. Within a storey and half a metre it is a mapper's
      // rounding; beyond either, the two do not touch.
      const over = aside < 0.5 && up > 3 ? 0 : 40 + aside;
      const drawn = bases([
        part(2, 0, 50, [0, 0, 40, 40]),
        part(3, 50 + up, 90, [over, 0, over + 40, 40]),
      ]);
      expect(drawn["way/3"]).toBe(base);
    },
  );

  it("reaches the half-filled outline drawn at the default height", () => {
    // Half the plot is covered, so the outline is drawn, 6 m high for want of
    // a height, and the block hung 144 m above it.
    const drawn = bases([
      box(1, { building: "office" }, PLOT),
      part(2, 150, 200, [5, 5, 30, 30]),
    ]);
    expect(drawn).toEqual({ "way/1": 0, "way/2": 6 });
  });

  it("happens at a map cell's edge only for a support that misses the cell", () => {
    // THE CELL CASE, and why it is narrow: a cell holds every way that touches
    // its box, whole. A shaft under the whole block touches wherever the block
    // does. Columns beyond the edge do not, so the cell knows a block on
    // nothing; it draws it to the ground rather than in the air.
    const outline = box(1, { building: "office", height: "90" }, PLOT);
    const block = part(2, 30, 90, PLOT);
    const columns = [
      part(3, 0, 30, [34, 4, 38, 8]),
      part(4, 0, 30, [34, 32, 38, 36]),
    ];
    const cellEdge = 20;
    const reaches = (f: OsmFeature) =>
      f.type === "way" &&
      f.geometry.some((p) => p.lng < cellEdge * DEG_PER_METRE);
    const inCell = [outline, block, ...columns].filter(reaches);
    expect(inCell).toEqual([outline, block]);
    expect(bases(inCell)).toEqual({ "way/2": 0 });
    // With the whole building at hand the columns carry it and stay visible.
    expect(bases([outline, block, ...columns])).toMatchObject({ "way/2": 30 });
  });
});

describe("a gap the map means", () => {
  // Why these tests matter: air under a volume is right for all of these, and
  // a rule that fills it turns a bridge into a wall. The tags that make a gap
  // legitimate are pinned one by one.
  const LEGITIMATE: readonly Tags[] = [
    { "building:part": "roof" },
    { "building:part": "canopy" },
    { "building:part": "carport" },
    { "building:part": "bridge" },
    { "building:part": "arch" },
    { "building:part": "balcony" },
    { bridge: "yes" },
    { man_made: "bridge" },
  ];

  it.each(LEGITIMATE)("%j keeps its gap", (tags) => {
    expect(bases([part(2, 20, 30, PLOT, tags)])).toEqual({ "way/2": 20 });
  });

  it("bridge=no is no bridge", () => {
    expect(bases([part(2, 20, 30, PLOT, { bridge: "no" })])).toEqual({
      "way/2": 0,
    });
  });

  it.each<Tags>([
    { building: "roof" },
    { building: "bridge" },
    { building: "yes", min_height: "20" },
    { building: "yes", "building:levels": "9", "building:min_level": "7" },
  ])("an outline tagged %j lets its parts start above the ground", (tags) => {
    const drawn = bases([box(1, tags, PLOT), part(2, 20, 30, PLOT)]);
    expect(drawn).toEqual({ "way/2": 20 });
  });

  it("a building with its own min_height keeps it", () => {
    const tags = { building: "yes", height: "30", min_height: "20" };
    expect(bases([box(1, tags, PLOT)])).toEqual({ "way/1": 20 });
  });

  it("a base no higher than a gate is taken as mapped", () => {
    // A gatehouse, an arcade or a house on stilts, whose supports nobody
    // mapped. An agent walks under it, so filling it would seal a real route.
    expect(bases([part(2, 4, 9, PLOT)])).toEqual({ "way/2": 4 });
    expect(bases([part(2, 15, 40, PLOT)])).toEqual({ "way/2": 15 });
    expect(bases([part(2, 15.5, 40, PLOT)])).toEqual({ "way/2": 0 });
  });

  it("an untagged bridge between two towers is held by them", () => {
    const drawn = bases([
      part(2, 0, 60, [0, 0, 10, 40]),
      part(3, 0, 60, [30, 0, 40, 40]),
      part(4, 30, 40, [10, 10, 30, 30]),
    ]);
    expect(drawn).toEqual({ "way/2": 0, "way/3": 0, "way/4": 30 });
  });

  it("an arch is held by its legs, a roof by its columns", () => {
    const drawn = bases([
      OUTLINE,
      part(2, 0, 30, [0, 0, 4, 40]),
      part(3, 0, 30, [36, 0, 40, 40]),
      part(4, 30, 60, PLOT),
    ]);
    expect(drawn["way/4"]).toBe(30);
  });

  it("a deck wider than its shaft is held by the shaft", () => {
    // A television tower: the pod is ten times the shaft's plan.
    const drawn = bases([
      part(2, 0, 200, [18, 18, 22, 22]),
      part(3, 150, 160, PLOT),
    ]);
    expect(drawn["way/3"]).toBe(150);
  });

  it("follows the chain of volumes down to the ground", () => {
    const drawn = bases([
      part(2, 0, 50, [0, 0, 10, 10]),
      part(3, 45, 60, [10, 0, 20, 10]),
      part(4, 60, 70, [12, 0, 40, 10]),
    ]);
    expect(drawn).toEqual({ "way/2": 0, "way/3": 45, "way/4": 60 });
  });
});

describe("the obstacles agree with the picture", () => {
  // Why this test matters: a volume that starts above the ground is passable.
  // A block now drawn down to the street has to block it, or an agent walks
  // through a wall that is on screen.
  const solid = (features: readonly OsmFeature[]): OsmFeatureKey[] =>
    solidBuildingFootprints(features).map((s) => featureKey(s.feature));

  it("is solid where the block was brought down, open where a gap is meant", () => {
    expect(solid([OUTLINE, part(2, 150, 200, PLOT)])).toEqual(["way/2"]);
    expect(
      solid([part(2, 150, 200, PLOT, { "building:part": "bridge" })]),
    ).toEqual([]);
  });

  it("does not depend on the latitude the lat/lng frame is stretched at", () => {
    // 60 degrees north: a degree of longitude is half as long.
    const north = (f: OsmFeature): OsmFeature =>
      f.type === "way"
        ? {
            ...f,
            geometry: f.geometry.map((p) => ({
              lat: p.lat + 60,
              lng: p.lng * 2,
            })),
          }
        : f;
    // 1.2 m apart is no contact, 0.2 m is a mapper's imprecision.
    const pair = (gap: number) =>
      [
        part(2, 0, 60, [0, 0, 10, 10]),
        part(3, 30, 60, [10 + gap, 0, 20, 10]),
      ].map(north);
    expect(solid(pair(1.2))).toEqual(["way/2", "way/3"]);
    expect(solid(pair(0.2))).toEqual(["way/2"]);
  });
});

describe("a building whose parts reach the ground", () => {
  // Why this property matters: the rule may only ever touch what floats. Every
  // raised part here stands on or against something that reaches the ground, so
  // each keeps its mapped base, whatever order the map lists them in.
  const stack = fc
    .array(fc.integer({ min: 3, max: 40 }), { minLength: 1, maxLength: 6 })
    .chain((storeys) =>
      fc.record({
        storeys: fc.constant(storeys),
        insets: fc.array(fc.double({ min: 0, max: 2.5, noNaN: true }), {
          minLength: storeys.length,
          maxLength: storeys.length,
        }),
        seed: fc.integer(),
      }),
    );

  it("keeps every part's own base, in any input order", () => {
    fc.assert(
      fc.property(stack, ({ storeys, insets, seed }) => {
        let base = 0;
        let inset = 0;
        const parts = storeys.map((h, i) => {
          inset += insets[i] ?? 0;
          const p = part(i + 2, base, base + h, [
            inset,
            inset,
            40 - inset,
            40 - inset,
          ]);
          base += h;
          return p;
        });
        const expected = Object.fromEntries(
          parts.map((p) => [`way/${p.id}`, Number(p.tags["min_height"] ?? 0)]),
        );
        const features = [OUTLINE, ...parts].sort(
          (a, b) => ((a.id * 31) ^ seed) - ((b.id * 31) ^ seed),
        );
        const { "way/1": _outline, ...drawn } = bases(features);
        expect(drawn).toEqual(expected);
      }),
    );
  });
});

describe("a tower split over two chunks", () => {
  // Why these tests matter: buildings are drawn in chunks of 920 m, a volume in
  // the chunk of its own centre, so a tower on a chunk border is two objects.
  // If one could be culled while its part of the tower is in view, the top
  // would float. Neither can: the chunks hold every vertex, nothing culls by
  // distance, and each object's sphere holds all of its own vertices.
  const shaft = part(2, 0, 150, [870, 0, 930, 40]);
  const crown = part(3, 150, 200, [920, 0, 936, 40]);
  const outline = box(1, { building: "office" }, [870, 0, 936, 40]);
  const objects = buildingObjects(
    buildCity([outline, shaft, crown], { frame: FRAME }, { window: WINDOW })
      .buildings,
  );

  it("is two objects that together hold the tower from ground to top", () => {
    expect(objects.length).toBe(2);
    const spans = objects
      .map((o) => {
        o.geometry.computeBoundingBox();
        const { min, max } = o.geometry.boundingBox as THREE.Box3;
        return [Math.round(min.y), Math.round(max.y)];
      })
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    expect(spans).toEqual([
      [0, 150],
      [150, 200],
    ]);
  });

  it("culls no object with a vertex in view, from any side or distance", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.double({ min: 60, max: 9000, noNaN: true }),
        fc.double({ min: 2, max: 1500, noNaN: true }),
        fc.double({ min: -300, max: 300, noNaN: true }),
        (yaw, distance, up, aside) => {
          const camera = new THREE.PerspectiveCamera(50, 0.5, 1, 20_000);
          camera.position.set(
            920 + distance * Math.sin(yaw),
            up,
            distance * Math.cos(yaw),
          );
          camera.lookAt(920 + aside, 100, aside);
          camera.updateMatrixWorld();
          const frustum = new THREE.Frustum().setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(
              camera.projectionMatrix,
              camera.matrixWorldInverse,
            ),
          );
          for (const object of objects) {
            const at = object.geometry.getAttribute("position");
            const p = new THREE.Vector3();
            let inView = false;
            for (let i = 0; i < at.count && !inView; i += 1) {
              inView = frustum.containsPoint(p.fromBufferAttribute(at, i));
            }
            expect(!inView || frustum.intersectsObject(object)).toBe(true);
          }
        },
      ),
    );
  });
});

describe("the captured cities", () => {
  // Why this test matters: it is the count of what the rule touches on real
  // data. A volume whose drawn base is not its tagged one was brought down.
  it("brings nothing down: every raised part in them is held", () => {
    let raised = 0;
    const changed: Record<string, string[]> = {};
    for (const site of CORPUS_SITES) {
      const { features } = parseOverpassJson(loadSite(site.id).payload);
      const byKey = new Map(features.map((f) => [`${f.type}/${f.id}`, f]));
      const volumes = buildBuildings(features, {
        frame: enuFrameAt(site.position),
      });
      raised += volumes.filter((v) => v.heights.minHeightM > 15).length;
      const down = volumes
        .filter((v) => {
          const tags = byKey.get(v.feature)?.tags ?? {};
          return resolveHeights(tags).minHeightM !== v.heights.minHeightM;
        })
        .map((v) => v.feature);
      if (down.length > 0) changed[site.id] = down;
    }
    expect(changed).toEqual({});
    // Not an empty check: these are the volumes the rule had to judge.
    expect(raised).toBeGreaterThan(200);
  });
});
