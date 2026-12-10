import { describe, expect, it } from "vitest";

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { toGeometry } from "../model/osm-geometry.js";
import { inventForestTrees } from "./forest-tiles.js";
import { enuFrameAt } from "./enu.js";
import { roadWidthM } from "./roads.js";
import {
  ROW_MAPPED_TREE_CLEAR_M,
  nearMappedTree,
  treeExclusion,
  treeRowSpots,
} from "./tree-grid.js";

/**
 * WHY THESE TESTS MATTER. The forest tile builder shares these rules and
 * builds each tile in its own frame: a clearance
 * measured in a caller's frame would put a tree right at the clearance into
 * one build and not another, because an equirectangular frame fixes its east
 * scale at its origin (about 0.09 % off for a frame 5 km north at 50 deg N).
 * Each test places a point a tenth of a millimetre either side of a clearance,
 * measured where the tree stands, and asks a near and a far frame for the
 * same verdict.
 */
const TREE: LatLng = { lat: 50.0012, lng: 8.0021 };
const local = enuFrameAt(TREE);
const NEAR = enuFrameAt(TREE);
const FAR = enuFrameAt(local.toLatLng({ x: 0, y: 5000 }));
const window = {
  south: TREE.lat - 0.01,
  west: TREE.lng - 0.01,
  north: TREE.lat + 0.01,
  east: TREE.lng + 0.01,
};
/** A box around the same tree whose centre is about 4 km north of it. */
const farBox = {
  south: TREE.lat - 0.01,
  west: TREE.lng - 0.01,
  north: TREE.lat + 0.07,
  east: TREE.lng + 0.01,
};

describe("treeExclusion", () => {
  // A north-south road east of the tree: the east distance is the one a far
  // frame's fixed east scale gets wrong.
  const road: OsmFeature = {
    type: "way",
    id: 1,
    tags: { highway: "residential", width: "6" },
    geometry: [
      local.toLatLng({ x: 10, y: -50 }),
      local.toLatLng({ x: 10, y: 50 }),
    ],
  };
  const half = roadWidthM(road.tags) / 2;

  it("gives a tree at the road clearance the same verdict in any frame", () => {
    for (const [offsetM, expected] of [
      [-0.0001, true],
      [0.0001, false],
    ] as const) {
      // The tree stands 10 m west of the road: the margin puts the clearance
      // a tenth of a millimetre beyond or short of it.
      const roadMarginM = 10 - half - offsetM;
      for (const frame of [NEAR, FAR]) {
        const blocked = treeExclusion([road], frame, window, undefined, {
          roadMarginM,
        });
        expect(blocked(TREE), `offset ${offsetM}, far ${frame === FAR}`).toBe(
          expected,
        );
      }
    }
  });
});

describe("the mapped-tree clearance of a row", () => {
  const row: OsmFeature = {
    type: "way",
    id: 2,
    tags: { natural: "tree_row" },
    geometry: [
      local.toLatLng({ x: -4, y: 0 }),
      local.toLatLng({ x: 76, y: 0 }),
    ],
  };
  const geometry = toGeometry(row);
  if (!geometry.ok) throw new Error("row geometry");
  const spot = [...treeRowSpots(geometry.geometry, "way/2", 8)][0]!.at;
  const spotFrame = enuFrameAt(spot);
  const mappedAt = (eastM: number): LatLng =>
    spotFrame.toLatLng({ x: eastM, y: 0 });

  it("measures the clearance where the row tree stands", () => {
    expect(
      nearMappedTree([mappedAt(ROW_MAPPED_TREE_CLEAR_M - 0.0001)], spot),
    ).toBe(true);
    expect(
      nearMappedTree([mappedAt(ROW_MAPPED_TREE_CLEAR_M + 0.0001)], spot),
    ).toBe(false);
  });

  // The forest tiles plant each area in a frame of its own: two boxes
  // around the same row, one tight and one far off-centre, must agree.
  it("keeps or drops a row tree at the clearance alike in any area's frame", () => {
    for (const [offsetM, kept] of [
      [-0.0001, false],
      [0.0001, true],
    ] as const) {
      const mapped: OsmFeature = {
        type: "node",
        id: 3,
        tags: { natural: "tree" },
        position: mappedAt(-ROW_MAPPED_TREE_CLEAR_M - offsetM),
      };
      for (const [name, box] of [
        ["tight", window],
        ["off-centre", farBox],
      ] as const) {
        const trees = inventForestTrees([row, mapped], {
          box,
          owns: () => true,
        });
        const first = trees.some((t) => {
          const p = spotFrame.toEnu(t.at);
          return Math.hypot(p.x, p.y) < 0.001;
        });
        expect(first, `offset ${offsetM}, ${name}`).toBe(kept);
      }
    }
  });
});
