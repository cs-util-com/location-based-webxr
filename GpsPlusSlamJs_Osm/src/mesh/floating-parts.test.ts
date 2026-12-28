import type * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  featureKey,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { parseOverpassJson } from "../model/overpass-parser.js";
import { CORPUS_SITES } from "../places/sites.js";
import {
  bases,
  box,
  DEG_PER_METRE_EAST,
  OUTLINE,
  part,
  PLOT,
  splitTowerObjects,
  type Box,
  type Tags,
} from "../test-utils/box-buildings.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { buildBuildings, solidBuildingFootprints } from "./buildings.js";
import { resolveHeights } from "./building-heights.js";
import { enuFrameAt } from "./enu.js";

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

  // Why these tests matter: a roof or a balcony may hang at any height, but it
  // hangs on its tower. Taken for a support it kept the whole top in the air
  // above a shaft that nobody drew.
  it.each<[string, number, number, Box, string]>([
    ["a roof on top", 200, 210, PLOT, "roof"],
    ["a canopy a storey over it", 202, 203, PLOT, "canopy"],
    ["a balcony on its side", 170, 171, [40, 10, 42, 30], "balcony"],
    ["a balcony at its foot", 150, 151, [40, 10, 42, 30], "balcony"],
    ["a balcony just below its foot", 149, 150, [40, 10, 42, 30], "balcony"],
  ])("is not held in the air by %s", (_what, base, top, where, kind) => {
    const drawn = bases([
      OUTLINE,
      part(2, 150, 200, PLOT),
      part(3, base, top, where, { "building:part": kind }),
    ]);
    expect(drawn).toEqual({ "way/2": 0, "way/3": base });
  });

  it("is not held by its roof or balcony when it is as thin as a deck", () => {
    // Why this test matters: such a part may carry a thin volume, and only
    // where that one starts keeps it from holding the top it hangs on. The
    // plant room (way/4) stands on the roof part and touches the top too: a
    // hold handed on downwards would float the top by that detour.
    const drawn = bases([
      OUTLINE,
      part(2, 190, 200, PLOT),
      part(3, 200, 205, [0, 0, 20, 40], { "building:part": "roof" }),
      part(4, 202, 206, [20, 0, 30, 40]),
      part(5, 195, 196, [40, 10, 42, 30], { "building:part": "balcony" }),
    ]);
    expect(drawn).toEqual({
      "way/2": 0,
      "way/3": 200,
      "way/4": 202,
      "way/5": 195,
    });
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
        { lat: 0, lng: 40 * DEG_PER_METRE_EAST },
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

  // Why the next tests matter: a top wider than what is left of its support
  // sees the ground past it. Drawn down to that ground it becomes a drum as
  // wide as the pod, or a wall around the pitch, and hides the shaft.
  it.each([
    ["on the shaft's middle", [18, 18, 22, 22]],
    ["on a mast thinner than the grid", [19.8, 19.8, 20.8, 20.8]],
  ] as const)("keeps a pod over a too short shaft %s", (_where, shaftBox) => {
    const shaft = box(
      3,
      { "building:part": "yes", "building:levels": "40" },
      shaftBox,
    );
    const drawn = bases([shaft, part(2, 150, 160, PLOT)]);
    expect(drawn).toEqual({ "way/3": 0, "way/2": 120 });
  });

  it("puts a ring roof on the stands under it, not on the pitch", () => {
    const ring = (
      id: number,
      tags: Tags,
      outer: Box,
      inner: Box,
    ): OsmFeature => {
      const ringOf = (b: Box) => {
        const way = box(0, {}, b);
        return way.type === "way" ? way.geometry : [];
      };
      return {
        type: "relation",
        id,
        tags: { type: "multipolygon", "building:part": "yes", ...tags },
        members: [
          { type: "way", ref: 91, role: "outer", geometry: ringOf(outer) },
          { type: "way", ref: 92, role: "inner", geometry: ringOf(inner) },
        ],
      };
    };
    const drawn = bases([
      part(2, 0, 20, [0, 0, 100, 20]),
      part(3, 0, 20, [0, 80, 100, 100]),
      part(4, 0, 20, [0, 20, 20, 80]),
      part(5, 0, 20, [80, 20, 100, 80]),
      ring(
        6,
        { min_height: "25", height: "28" },
        [0, 0, 100, 100],
        [20, 20, 80, 80],
      ),
    ]);
    expect(drawn["relation/6"]).toBe(20);
  });

  it.each([
    [74, 0],
    [75, 75],
  ])(
    "takes a roof %d m up as the rest of a support at 150 m: base %d",
    (podium, base) => {
      // A podium beside the missing shaft is no shaft: resting the block on it
      // leaves the tower hanging over the street next to it. That is what the
      // rule still does from half the block's base on: 75 is an accepted error
      // (the sidecar's Known limits), not the wanted answer. It is pinned to
      // show where the rule turns.
      const drawn = bases([
        part(3, 0, podium, [0, 0, 40, 20]),
        part(2, 150, 200, PLOT),
      ]);
      expect(drawn["way/2"]).toBe(base);
    },
  );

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
      f.geometry.some((p) => p.lng < cellEdge * DEG_PER_METRE_EAST);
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
    { "building:part": "corridor" },
    { bridge: "yes" },
    { man_made: "bridge" },
  ];

  it.each(LEGITIMATE)("%j keeps its gap", (tags) => {
    expect(bases([part(2, 20, 30, PLOT, tags)])).toEqual({ "way/2": 20 });
  });

  it("keeps a canopy over a raised walkway, and what the walkway carries", () => {
    // Why this test matters: a part with a meant gap holds nothing below it,
    // but it still stands itself and still carries. An untagged piece of the
    // same deck and a kiosk on it must not become walls down to the street.
    const drawn = bases([
      part(2, 20, 21, [0, 0, 40, 5], { bridge: "yes" }),
      part(3, 20, 21, [40, 0, 60, 5]),
      part(4, 21, 23, [50, 0, 55, 5]),
      part(5, 24, 25, [0, 0, 60, 5], { "building:part": "canopy" }),
    ]);
    expect(drawn).toEqual({
      "way/2": 20,
      "way/3": 20,
      "way/4": 21,
      "way/5": 24,
    });
  });

  it("keeps a tower on a bridge at the bridge", () => {
    // Why this test matters: the tower is far thicker than a deck, and it still
    // stands on the bridge and not in the river.
    const drawn = bases([
      part(2, 20, 24, PLOT, { "building:part": "bridge" }),
      part(3, 24, 70, [10, 10, 30, 30]),
    ]);
    expect(drawn).toEqual({ "way/2": 20, "way/3": 24 });
  });

  it("lets a part with a meant gap pass on the hold of a tower", () => {
    // Why this test matters: the corridor hangs on a tower that stands, so it
    // is a link of a chain from the ground and holds the lower stair too.
    const drawn = bases([
      part(2, 0, 60, [0, 0, 10, 40]),
      part(3, 30, 33, [10, 10, 30, 20], { "building:part": "corridor" }),
      part(4, 28, 32, [30, 10, 40, 20]),
    ]);
    expect(drawn).toEqual({ "way/2": 0, "way/3": 30, "way/4": 28 });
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

  it("brings a part down to its outline's own min_height, not past it", () => {
    // The outline says where the building starts. Its part starts higher than
    // that, and sealing the passage below would close a mapped route.
    const outline = box(
      1,
      { building: "yes", min_height: "20", height: "60" },
      PLOT,
    );
    const features = [outline, part(2, 24, 60, PLOT)];
    expect(bases(features)).toEqual({ "way/2": 20 });
    expect(solidBuildingFootprints(features)).toEqual([]);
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

  describe("a skyway between towers whose height is only a guess", () => {
    // Why these tests matter: a guessed top says nothing about how high the
    // tower goes, so a skyway above it is no sign of a missing part. Brought
    // down it is a solid wall across the street, also for an agent.
    const LEFT: Box = [0, 0, 10, 40];
    const RIGHT: Box = [30, 0, 40, 40];
    const between = (tags: Tags, right: Tags = tags, reach = 0) => [
      box(2, tags, LEFT),
      box(3, right, RIGHT),
      part(4, 36, 40, [10 - reach, 15, 30 + reach, 20]),
    ];

    it.each<Tags>([
      { building: "yes", "building:levels": "10" },
      { building: "yes" },
      { "building:part": "yes", "building:levels": "10" },
      { building: "yes", height: "tall" },
    ])("keeps its gap between %j", (tags) => {
      expect(bases(between(tags))["way/4"]).toBe(36);
      expect(bases(between(tags, tags, 0.4))["way/4"]).toBe(36);
      expect(
        solidBuildingFootprints(between(tags)).map((s) => s.feature.id),
      ).toEqual([2, 3]);
    });

    it("comes down where the towers' heights are mapped and end below", () => {
      const tags = { building: "yes", height: "30" };
      expect(bases(between(tags))["way/4"]).toBe(0);
      expect(bases(between(tags, { building: "yes" }))["way/4"]).toBe(0);
    });

    it("rests on a mapped roof it reaches over, from half its base on", () => {
      // Why this test matters: it shows where the wall across the street stops.
      // Over a roof at 18 m or more the deck, which starts at 36 m, takes that
      // roof for its support and leaves the street open below it.
      const over = (height: string) =>
        bases(between({ building: "yes", height }, undefined, 5))["way/4"];
      expect(over("30")).toBe(30);
      expect(over("18")).toBe(18);
      expect(over("17")).toBe(0);
    });

    it("does not let guessed neighbours hold the top of a tower", () => {
      // In a closed row nearly every tower touches houses without a height.
      // The block is far thicker than a skyway, or has a house on one side.
      const house = { building: "yes" };
      const row = (top: number, ...houses: Box[]) => [
        ...houses.map((where, i) => box(10 + i, house, where)),
        part(4, 150, top, [10, 0, 30, 40]),
      ];
      expect(bases(row(200, LEFT, RIGHT))["way/4"]).toBe(0);
      expect(bases(row(155, LEFT))["way/4"]).toBe(0);
    });

    it.each([5, 10, 12, 13])(
      "does not let a roof part of %d m between them hold the top under it",
      (thick) => {
        // Why this test matters: the roof reaches both houses like a skyway.
        // Held by them, it would hand the hold down to the top it lies on, and
        // the whole tower top would float. 13 m is past the thickness of a
        // skyway, so the answer must not turn there.
        const house = { building: "yes" };
        const drawn = bases([
          OUTLINE,
          part(2, 150, 200, PLOT),
          part(3, 200, 200 + thick, PLOT, { "building:part": "roof" }),
          box(10, house, [-20, 0, 0, 40]),
          box(11, house, [40, 0, 60, 40]),
        ]);
        expect(drawn).toMatchObject({ "way/2": 0, "way/3": 200 });
      },
    );

    it("does not lean on towers that start above it", () => {
      const upper = {
        "building:part": "yes",
        min_height: "44",
        "building:levels": "20",
      };
      const drawn = bases([
        part(5, 0, 44, [-20, 0, -5, 40]),
        part(6, 0, 44, [45, 0, 60, 40]),
        box(2, upper, [-20, 0, 10, 40]),
        box(3, upper, [30, 0, 60, 40]),
        part(4, 30, 34, [10, 15, 30, 20]),
      ]);
      expect(drawn).toMatchObject({ "way/2": 44, "way/3": 44, "way/4": 0 });
    });

    it("does not take a block over a guessed shaft for a skyway", () => {
      const shaft = { "building:part": "yes", "building:levels": "40" };
      const drawn = bases([
        box(2, shaft, [0, 0, 20, 40]),
        box(3, shaft, [20, 0, 40, 40]),
        part(4, 160, 164, PLOT),
      ]);
      expect(drawn["way/4"]).toBe(120);
    });
  });

  it.each([0, 23.8, 43.9, 44.1, 63.9, 64.1])(
    "finds each neighbour once with the city moved %d m north",
    (north) => {
      // Neighbours are looked up in bands of the plan. A contact lost at a
      // band's edge drops a block that is held, and a neighbour met in two
      // bands would count as both ends of a skyway.
      const at = (b: Box): Box => [b[0], b[1] + north, b[2], b[3] + north];
      const held = bases([
        part(2, 0, 60, at([0, 0, 20, 20])),
        part(3, 50, 90, at([0, 20.2, 20, 40])),
      ]);
      expect(held["way/3"]).toBe(50);
      const oneEnd = bases([
        box(2, { building: "yes" }, at([0, 0, 10, 40])),
        part(3, 36, 40, at([10, 5, 30, 35])),
      ]);
      expect(oneEnd["way/3"]).toBe(0);
    },
  );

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

describe("a tower split over two chunks", () => {
  // Why these tests matter: buildings are drawn in chunks of 920 m, a volume in
  // the chunk of its own centre, so a tower on a chunk border is two objects.
  // If one could be culled while its part of the tower is in view, the top
  // would float. The chunks hold every vertex and nothing culls by distance;
  // that no view culls one is in floating-parts.property.test.ts.
  const objects = splitTowerObjects();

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
