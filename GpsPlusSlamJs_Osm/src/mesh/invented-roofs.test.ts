import { describe, expect, it } from "vitest";

import type { OsmTags } from "../model/osm-feature.js";
import type { EnuPoint } from "./enu.js";
import {
  inventedRoofMesh,
  inventedTotalM,
  planInventedRoofs,
  type InventedFootprint,
  type InventedPlan,
  type InventedRoof,
} from "./invented-roofs.js";
import { ROOFSCAPE_DEFAULTS } from "./roofscape-rules.js";

/**
 * The invented roofs over small hand-built neighbourhoods.
 *
 * WHY THIS FILE MATTERS. These plans decide what an untagged house looks like
 * in every city the library draws, and the obstacle index takes its heights
 * from the same plans. The cases below pin what the rules promise in
 * geometric terms (the eave reaches past a free wall and not past a shared
 * one, a deep house is cut flat at the rise limit, a stated height is the
 * whole building, the drawn top is the planned top) rather than pinning the
 * code's own output.
 */

const P = ROOFSCAPE_DEFAULTS;

const rect = (x: number, y: number, w: number, h: number): EnuPoint[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

function footprint(
  key: string,
  ring: EnuPoint[],
  tags: OsmTags = { building: "yes" },
  extra: Partial<InventedFootprint> = {},
): InventedFootprint {
  const n = ring.length;
  return {
    key: key as InventedFootprint["key"],
    tags,
    at: {
      x: ring.reduce((s, p) => s + p.x, 0) / n,
      y: ring.reduce((s, p) => s + p.y, 0) / n,
    },
    polygons: [[ring]],
    hasParts: false,
    ...extra,
  };
}

const planOf = (
  fs: InventedFootprint[],
  key: string,
): InventedPlan | undefined =>
  planInventedRoofs(fs).get(key as InventedFootprint["key"]);

function roofOf(fs: InventedFootprint[], key: string): InventedRoof {
  const plan = planOf(fs, key);
  if (plan?.kind !== "roof") throw new Error(`no roof for ${key}`);
  return plan;
}

describe("planInventedRoofs: who gets a roof", () => {
  it("gives a lone untagged house a roof whose top is eave plus rise", () => {
    const plan = roofOf([footprint("way/1", rect(0, 0, 12, 8))], "way/1");
    // 96 m2, untagged: the house band of the rules.
    expect(plan.eaveM).toBeGreaterThanOrEqual(5);
    expect(plan.eaveM).toBeLessThanOrEqual(6.2);
    expect(plan.totalM).toBeCloseTo(
      plan.eaveM + plan.roof.ridgeT * plan.tan,
      9,
    );
    expect(plan.totalM - plan.eaveM).toBeLessThanOrEqual(P.maxRiseM + 1e-9);
    expect(inventedTotalM(plan)).toBe(plan.totalM);
  });

  it("keeps every building the map says something about", () => {
    // Tags win: none of these is planned, so each keeps the library volume.
    const fs = [
      footprint("way/1", rect(0, 0, 10, 8), {
        building: "yes",
        "roof:shape": "gabled",
      }),
      footprint(
        "way/2",
        rect(30, 0, 10, 8),
        { "building:part": "yes" },
        {
          outlineKey: "way/9" as InventedFootprint["key"],
        },
      ),
      footprint(
        "way/3",
        rect(60, 0, 10, 8),
        { building: "yes" },
        {
          hasParts: true,
        },
      ),
      footprint("way/4", rect(90, 0, 10, 8), { building: "carport" }),
      footprint("way/5", rect(120, 0, 10, 8), {
        building: "yes",
        height: "30",
      }),
      {
        ...footprint("way/6", rect(150, 0, 10, 8)),
        polygons: [[rect(150, 0, 10, 8)], [rect(170, 0, 10, 8)]],
      },
    ];
    const plans = planInventedRoofs(fs);
    expect([...plans.keys()]).toEqual([]);
  });

  it("refuses a roof to a shop, a hall and a flat-roofed neighbourhood", () => {
    const shop = planOf(
      [footprint("way/1", rect(0, 0, 10, 8), { building: "retail" })],
      "way/1",
    );
    expect(shop).toMatchObject({ kind: "lid", why: "flat by class" });
    const hall = planOf([footprint("way/2", rect(0, 0, 60, 50))], "way/2");
    expect(hall).toMatchObject({ kind: "lid", why: "large footprint" });

    // Five tagged flat roofs within 200 m: the untagged one is refused too.
    const flats = [0, 1, 2, 3, 4].map((i) =>
      footprint(`way/${10 + i}`, rect(20 * i + 20, 0, 10, 8), {
        building: "yes",
        "roof:shape": "flat",
      }),
    );
    const plan = planOf(
      [...flats, footprint("way/1", rect(0, 0, 10, 8))],
      "way/1",
    );
    expect(plan).toMatchObject({ kind: "lid", why: "flat roofs nearby" });
  });

  it("counts no neighbourhood for a building that keeps its own roof", () => {
    // Why: the count is the expensive step, and a tagged city is mostly
    // buildings that never use it. Each count reads this limit.
    let reads = 0;
    const params = {
      ...P,
      get priorMinEvidence() {
        reads += 1;
        return P.priorMinEvidence;
      },
    };
    const kept = [
      footprint("way/1", rect(0, 0, 10, 8), {
        building: "yes",
        "roof:shape": "gabled",
      }),
      footprint(
        "way/2",
        rect(30, 0, 10, 8),
        { building: "yes" },
        { hasParts: true },
      ),
    ];
    expect(planInventedRoofs(kept, { params }).size).toBe(0);
    expect(reads).toBe(0);
    const untagged = footprint("way/3", rect(60, 0, 10, 8));
    expect(planInventedRoofs([...kept, untagged], { params }).size).toBe(1);
    expect(reads).toBeGreaterThan(0);
  });

  it("does not depend on the order the footprints arrive in", () => {
    const fs = [
      footprint("way/1", rect(0, 0, 12, 8)),
      footprint("way/2", rect(12, 0, 9, 8)),
      footprint("way/3", rect(40, 5, 14, 10)),
    ];
    const one = planInventedRoofs(fs);
    const two = planInventedRoofs([...fs].reverse());
    for (const key of one.keys()) {
      expect(two.get(key)).toEqual(one.get(key));
    }
  });
});

describe("planInventedRoofs: the roof's shape", () => {
  it("stands vertical on a shared wall and reaches past none of it", () => {
    // Two terraced houses: way/1's wall 1 (x = 12) is way/2's wall 3.
    const fs = [
      footprint("way/1", rect(0, 0, 12, 8)),
      footprint("way/2", rect(12, 0, 9, 8)),
    ];
    const plan = roofOf(fs, "way/1");
    const onShared = plan.roof.faces.filter(
      (f) => f.ring === 0 && f.wall === 1,
    );
    expect(onShared.length).toBeGreaterThan(0);
    expect(onShared.every((f) => f.vertical)).toBe(true);
    // The eave ring keeps the shared wall's line: x = 12 at both its corners.
    const eave = plan.roofRings[0] ?? [];
    expect(eave[1]?.x).toBeCloseTo(12, 9);
    expect(eave[2]?.x).toBeCloseTo(12, 9);
    // And reaches past the long free wall by the overhang (the short free
    // wall opposite may stand as a gable, with no overhang).
    expect(eave[0]?.y).toBeCloseTo(-P.overhangM, 9);
  });

  it("cuts a deep house flat at the rise limit", () => {
    // 34 x 34, under 2 500 m2: a whole hip reaches t = 17, which even at the
    // floor slope would rise 6.1 m, past the limit.
    const plan = roofOf([footprint("way/1", rect(0, 0, 34, 34))], "way/1");
    expect(plan.style).toBe("cut");
    expect(plan.tan).toBe(P.tanFloor);
    expect(plan.roof.caps.length).toBeGreaterThan(0);
    expect(plan.totalM - plan.eaveM).toBeCloseTo(P.maxRiseM, 6);
  });

  it("fits the roof inside a stated height", () => {
    const plan = roofOf(
      [
        footprint("way/1", rect(0, 0, 12, 8), {
          building: "yes",
          height: "11",
        }),
      ],
      "way/1",
    );
    expect(plan.totalM).toBeCloseTo(11, 9);
  });

  it("puts gables on about the share of houses the rules ask for", () => {
    // 200 lone rectangles: each wants a gable with probability gableShare,
    // and a lone rectangle's two short ends always qualify.
    let gables = 0;
    for (let i = 0; i < 200; i++) {
      const plan = roofOf(
        [footprint(`way/${i}`, rect(0, 0, 12, 8))],
        `way/${i}`,
      );
      if (plan.style === "gable") gables += 1;
    }
    expect(gables / 200).toBeGreaterThan(P.gableShare - 0.1);
    expect(gables / 200).toBeLessThan(P.gableShare + 0.1);
  });
});

describe("inventedRoofMesh", () => {
  const ground = { lowest: 100, rise: 1.5 };

  function maxY(positions: Float32Array): number {
    let top = -Infinity;
    for (let i = 1; i < positions.length; i += 3) {
      top = Math.max(top, positions[i] as number);
    }
    return top;
  }

  it("draws its top where the plan puts it, on the building's ground", () => {
    for (const ring of [rect(0, 0, 12, 8), rect(0, 0, 34, 34)]) {
      const plan = roofOf([footprint("way/1", ring)], "way/1");
      const mesh = inventedRoofMesh(plan, ground);
      expect(maxY(mesh.positions)).toBeCloseTo(
        ground.lowest + ground.rise + plan.totalM,
        3,
      );
    }
  });

  it("marks only the roof's own surfaces as roof", () => {
    const plan = roofOf([footprint("way/1", rect(0, 0, 12, 8))], "way/1");
    const mesh = inventedRoofMesh(plan, ground);
    const eave = ground.lowest + ground.rise + plan.eaveM;
    const { start, end } = mesh.roofVertices;
    expect(end).toBeGreaterThan(start);
    for (let v = start; v < end; v++) {
      expect(mesh.positions[v * 3 + 1]).toBeGreaterThanOrEqual(eave - 1e-3);
      // A roof surface faces up, never down.
      expect(mesh.normals[v * 3 + 1]).toBeGreaterThan(0);
    }
    expect(mesh.roofMethod).toBe("skeleton");
  });

  it("winds the eave's underside to face the ground", () => {
    // Why: the soffit is one-sided; wound the wrong way it is culled and the
    // eave reads as a hole from the street.
    const plan = roofOf([footprint("way/1", rect(0, 0, 12, 8))], "way/1");
    const { positions, normals, indices } = inventedRoofMesh(plan, ground);
    let soffits = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]].map(
        (i) => (i as number) * 3,
      ) as [number, number, number];
      if ((normals[a + 1] as number) > -0.5) continue;
      soffits += 1;
      const ux = (positions[b] as number) - (positions[a] as number);
      const uz = (positions[b + 2] as number) - (positions[a + 2] as number);
      const vx = (positions[c] as number) - (positions[a] as number);
      const vz = (positions[c + 2] as number) - (positions[a + 2] as number);
      // y of (b - a) x (c - a): negative is a front face looking down.
      expect(uz * vx - ux * vz).toBeLessThan(0);
    }
    expect(soffits).toBeGreaterThan(0);
  });
});

describe("a tall house without a mapped roof", () => {
  // Why this block matters: old towns of five to eight floors were seas of
  // flat lids, because every house stating more than 14 m kept its flat top.
  // The mapped roofs around it tell an old town from a modern grid; without
  // them nothing is invented, or Manhattan gets gables.
  const tall = footprint("way/tall", rect(0, 0, 14, 12), {
    building: "yes",
    "building:levels": "6",
  });
  /** `n` mapped roofs in a row, the first `x` metres east. */
  const roofs = (
    n: number,
    x: number,
    shape: string,
    tags: OsmTags = {},
  ): InventedFootprint[] =>
    Array.from({ length: n }, (_, i) =>
      footprint(`way/${shape}${i}`, rect(x + i * 12, 40, 10, 10), {
        building: "yes",
        "roof:shape": shape,
        ...tags,
      }),
    );

  it("takes a roof where most mapped roofs nearby are pitched", () => {
    const plan = roofOf([tall, ...roofs(5, 0, "gabled")], "way/tall");
    // Six levels are the walls; the roof stands on them.
    expect(plan.eaveM).toBe(18);
    expect(plan.totalM).toBeGreaterThan(19);
  });

  it("keeps its flat top where they are flat, or too few to tell", () => {
    for (const around of [
      [],
      roofs(4, 0, "gabled"),
      roofs(5, 0, "flat"),
      [...roofs(5, 0, "gabled"), ...roofs(5, 60, "flat")],
    ]) {
      expect(planOf([tall, ...around], "way/tall")).toBeUndefined();
    }
  });

  it("looks further out when the roofs nearby are too few", () => {
    // Why: one city in two maps a roof here and there. Within 200 m a quarter
    // of Amsterdam's tall houses had evidence, within 600 m nearly all, and
    // the answers were right as often.
    expect(planOf([tall, ...roofs(5, 400, "gabled")], "way/tall")?.kind).toBe(
      "roof",
    );
    expect(
      planOf([tall, ...roofs(5, 700, "gabled")], "way/tall"),
    ).toBeUndefined();
    // The near ones decide when they are enough.
    expect(
      planOf(
        [tall, ...roofs(5, 0, "flat"), ...roofs(9, 400, "gabled")],
        "way/tall",
      ),
    ).toBeUndefined();
  });

  it("does not ask low houses further out", () => {
    // Why: in Tokyo the mapped roofs are those of small wooden houses, which
    // put gables on concrete blocks half a kilometre away.
    const cottages = roofs(5, 400, "gabled", { "building:levels": "2" });
    expect(planOf([tall, ...cottages], "way/tall")).toBeUndefined();
  });

  it("does not take a hall's vault or a slanted lid for a house roof", () => {
    // Why: a modern centre maps few roofs, and those are its station vaults
    // and slanted tops. They gave a third of Tokyo's blocks gables.
    for (const shape of ["round", "skillion", "dome"]) {
      const around = roofs(5, 0, shape);
      expect(planOf([tall, ...around], "way/tall")).toBeUndefined();
    }
  });

  it("stays flat above the tall limit and by its class", () => {
    const around = roofs(5, 0, "gabled");
    const tower = footprint("way/tall", rect(0, 0, 14, 12), {
      building: "yes",
      height: "30.5",
    });
    expect(planOf([tower, ...around], "way/tall")).toBeUndefined();
    const office = footprint("way/tall", rect(0, 0, 14, 12), {
      building: "commercial",
      height: "20",
    });
    const plan = planOf([office, ...around], "way/tall");
    expect(plan).toMatchObject({ kind: "lid", heightM: 20 });
  });

  it("ends at the height it states", () => {
    // Why: a stated height is measured to the ridge. A roof on top of it would
    // raise every such house by up to 5.5 m.
    const stated = footprint("way/tall", rect(0, 0, 14, 12), {
      building: "yes",
      height: "20",
    });
    const plan = roofOf([stated, ...roofs(5, 0, "gabled")], "way/tall");
    expect(plan.totalM).toBeCloseTo(20, 9);
  });
});

/**
 * WHY: 4 419 buildings in 22 city centres count floors in their roof and name no
 * shape. All were drawn flat, though 94 % of those that name both are pitched.
 */
describe("a house with floors in its roof and no shape", () => {
  const town = (shape: string): InventedFootprint[] =>
    [0, 1, 2, 3, 4].map((i) =>
      footprint(`way/${10 + i}`, rect(i * 20, 60, 10, 10), {
        building: "yes",
        "roof:shape": shape,
      }),
    );
  const floors = (tags: OsmTags, ring = rect(0, 0, 20, 14)) =>
    footprint("way/1", ring, {
      building: "yes",
      "building:levels": "5",
      "roof:levels": "1",
      ...tags,
    });
  const riseOf = (house: InventedFootprint): number => {
    const plan = roofOf([house, ...town("gabled")], "way/1");
    return plan.totalM - plan.eaveM;
  };

  it("takes a roof whatever stands around it, at any height and size", () => {
    // THE TAG ITSELF SAYS IT: asking the neighbours was right for 82 % of the
    // houses that name both, always sloped is right for 95 %.
    const wide = rect(0, 0, 70, 40);
    for (const around of [town("gabled"), town("flat"), []]) {
      for (const house of [
        floors({}),
        floors({ height: "36" }),
        floors({ "building:levels": "2" }, wide),
        floors({ building: "commercial" }),
        floors({ building: "commercial", height: "36" }, wide),
      ]) {
        expect(planOf([house, ...around], "way/1")?.kind).toBe("roof");
      }
    }
  });

  it("stays flat where the map says 0 floors", () => {
    expect(
      planOf([floors({ "roof:levels": "0" }), ...town("gabled")], "way/1"),
    ).toBeUndefined();
  });

  it("is as high as its floors, or as its mapped roof height", () => {
    expect(riseOf(floors({}))).toBeCloseTo(3, 6);
    expect(riseOf(floors({ "roof:levels": "2" }))).toBeCloseTo(6, 6);
    expect(riseOf(floors({ "roof:height": "4.5" }))).toBeCloseTo(4.5, 6);
  });

  it("stands on its floors, and inside a stated height", () => {
    const open = roofOf([floors({}), ...town("gabled")], "way/1");
    expect(open.eaveM).toBe(15);
    const stated = floors({ height: "20", "roof:levels": "2" });
    const plan = roofOf([stated, ...town("gabled")], "way/1");
    expect(plan.totalM).toBeCloseTo(20, 6);
    expect(plan.eaveM).toBeCloseTo(14, 6);
  });

  it("gets no spire from a mistyped number", () => {
    // Why: the slope ends at a church's, and a roof is at most half its house.
    const narrow = floors({ "roof:levels": "12" });
    const plan = roofOf([narrow, ...town("gabled")], "way/1");
    expect(plan.tan).toBeLessThanOrEqual(P.sacredTan + 1e-9);
    expect(
      riseOf(floors({ height: "10", "roof:levels": "3" }, rect(0, 0, 40, 30))),
    ).toBeLessThanOrEqual(5 + 1e-9);
  });
});
