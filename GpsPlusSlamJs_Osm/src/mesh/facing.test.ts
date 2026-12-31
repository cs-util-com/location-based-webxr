import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import {
  FACING_REACH_M,
  FACING_WALL_M,
  facingYaws,
  normalYaw,
} from "./facing.js";
import { buildPoiMarkers } from "./poi.js";
import { buildStreetFurniture } from "./street-furniture.js";

/**
 * WHY THESE TESTS MATTER. A yaw from the node's id turns a row of benches every
 * way at once and seats people facing a wall. Nothing fails when a sign is
 * wrong here: the benches just all look away from the path. So each direction
 * is written out as the compass bearing a person would name.
 */
const frame = enuFrameAt({ lat: 49.41, lng: 8.69 });
let id = 1;
const line = (
  tags: Record<string, string>,
  ...points: [number, number][]
): OsmFeature => ({
  type: "way",
  id: id++,
  tags,
  geometry: points.map(([x, y]) => frame.toLatLng({ x, y })),
});
/** A path running east-west, `y` metres north of the origin. */
const path = (y: number, tags: Record<string, string> = {}) =>
  line({ highway: "footway", ...tags }, [-50, y], [50, y]);
/** A house whose south wall is `y` metres north of the origin. */
const house = (y: number) =>
  line({ building: "yes" }, [-9, y], [9, y], [9, y + 8], [-9, y + 8], [-9, y]);

/** The compass bearing an item at the origin faces, or undefined. */
const bearing = (
  features: OsmFeature[],
  kind = "amenity=bench",
  x = 0,
): number | undefined => {
  const [yaw] = facingYaws([{ position: { x, y: 0 }, kind }], features, frame);
  if (yaw === undefined) return undefined;
  return Math.round(normalYaw(-yaw) * (180 / Math.PI)) % 360;
};

describe("facingYaws", () => {
  it("faces the nearest path", () => {
    expect(bearing([path(4)])).toBe(0);
    expect(bearing([path(-4)])).toBe(180);
    expect(bearing([line({ highway: "path" }, [3, -50], [3, 50])])).toBe(90);
    expect(bearing([path(4), path(-3)])).toBe(180);
  });

  it("leaves the item open when nothing is within reach", () => {
    expect(bearing([])).toBeUndefined();
    expect(bearing([path(FACING_REACH_M + 0.5)])).toBeUndefined();
    expect(bearing([path(FACING_REACH_M - 0.5)])).toBe(0);
  });

  it("turns away from the nearest wall when there is no path", () => {
    expect(bearing([house(2)])).toBe(180);
    // A path past the house's corner, in sight of the bench.
    const alley = line({ highway: "footway" }, [4, -50], [4, 1]);
    expect(bearing([house(2), alley])).toBe(90);
  });

  it("lets a machine or board against a wall try the wall first", () => {
    const beside = [house(FACING_WALL_M - 0.5), path(4)];
    expect(bearing(beside, "amenity=vending_machine")).toBe(180);
    expect(bearing(beside, "tourism=information")).toBe(180);
    expect(bearing(beside, "amenity=waste_basket")).toBe(0);
    // A step further out it stands free, and faces the path like the rest.
    const free = [house(FACING_WALL_M + 0.5), path(4)];
    expect(bearing(free, "amenity=vending_machine")).toBe(0);
  });

  it("turns neighbours along one edge alike", () => {
    const row = [-20, -7, 0, 3, 18].map((x) =>
      bearing([path(-2)], "amenity=bench", x),
    );
    expect(row).toEqual([180, 180, 180, 180, 180]);
  });

  it("ignores a path below ground and one the item stands on", () => {
    expect(bearing([path(4, { layer: "-1" })])).toBeUndefined();
    expect(bearing([path(0.1)])).toBeUndefined();
    expect(bearing([path(0.1), house(3)])).toBe(180);
  });

  it("takes the outline of a square for no path", () => {
    // WHY: people walk across a square, not along its outline. A bench on the
    // edge would look out of the square, or stand "on" the path and be seeded.
    const square = (y: number): OsmFeature => {
      const outline = [
        [-9, y],
        [9, y],
        [9, y + 30],
        [-9, y + 30],
        [-9, y],
      ].map(([x, north]) => frame.toLatLng({ x: x!, y: north! }));
      return {
        type: "relation",
        id: id++,
        tags: { type: "multipolygon", highway: "pedestrian" },
        members: [{ type: "way", ref: 1, role: "outer", geometry: outline }],
      };
    };
    expect(bearing([square(-1), path(4)])).toBe(0);
    expect(bearing([square(-0.1), path(4)])).toBe(0);
    expect(bearing([square(-1), house(3)])).toBe(180);
  });

  it("answers in [0, 2 pi)", () => {
    for (const yaw of [-1e-20, -0.1, 0, 7, -9 * Math.PI]) {
      expect(normalYaw(yaw)).toBeGreaterThanOrEqual(0);
      expect(normalYaw(yaw)).toBeLessThan(2 * Math.PI);
    }
  });
});

/**
 * WHY THESE MATTER. A bench by a fountain that looks at the path behind it, or
 * into the wall in front of it, is what people notice first about the guess.
 * `facing.ts.md` has the count behind each rule.
 */
describe("what a bench looks at", () => {
  const point = (tags: Record<string, string>, x: number, y: number) =>
    ({
      type: "node",
      id: id++,
      tags,
      position: frame.toLatLng({ x, y }),
    }) satisfies OsmFeature;
  const wall = (y: number, tags = { barrier: "wall" }) =>
    line(tags, [-9, y], [9, y]);
  const basin = (tags: Record<string, string>, y: number) =>
    line(tags, [-2, y], [2, y], [2, y + 4], [-2, y + 4], [-2, y]);

  it("faces a fountain or open water rather than the path", () => {
    for (const seen of [
      point({ amenity: "fountain" }, 0, 9),
      basin({ amenity: "fountain" }, 6),
      basin({ natural: "water" }, 6),
      line({ waterway: "river" }, [-50, 8], [50, 8]),
    ]) {
      expect(bearing([seen, path(-2)])).toBe(0);
    }
    // As far as mapped benches look at one, and no further.
    const away = (y: number) => point({ amenity: "fountain" }, 0, y);
    expect(bearing([away(11.5), path(-2)])).toBe(0);
    expect(bearing([away(12.5), path(-2)])).toBe(180);
    // Not even right before a far fountain may a wall or a house stand.
    expect(bearing([away(11.8), wall(11), path(-2)])).toBe(180);
    expect(bearing([away(11.8), house(11), path(-2)])).toBe(180);
    // A ditch is water nobody sits down to look at.
    expect(bearing([line({ waterway: "ditch" }, [-9, 3], [9, 3])])).toBe(
      undefined,
    );
  });

  it("does not look for a fountain behind a wall or a house", () => {
    const fountain = basin({ amenity: "fountain" }, 6);
    expect(bearing([fountain, wall(3), path(-4)])).toBe(180);
    expect(bearing([fountain, house(3), path(-4)])).toBe(180);
  });

  it("turns its back to a wall it stands against, whatever lies behind", () => {
    expect(bearing([wall(1), path(2)])).toBe(180);
    expect(bearing([wall(1, { barrier: "hedge" }), path(2)])).toBe(180);
    expect(bearing([house(1)])).toBe(180);
  });

  it("is not pulled by a path behind a wall", () => {
    // With another path in sight, that one; with none, away from the wall.
    expect(bearing([wall(2), path(3), path(-6)])).toBe(180);
    expect(bearing([wall(2), path(3)])).toBe(180);
  });

  it("sits between a wall and a basin with its face to the water", () => {
    const place = [
      basin({ amenity: "fountain" }, 4),
      wall(-2, { barrier: "retaining_wall" }),
      path(-3),
    ];
    expect(bearing(place)).toBe(0);
  });

  it("sees water and a fountain over a low fence some way off", () => {
    // WHY: a railing between a promenade and a river hides no river from who
    // sits there. Not so a wall or a fence as tall as a person.
    const river = line({ waterway: "river" }, [-50, 8], [50, 8]);
    for (const seen of [river, point({ amenity: "fountain" }, 0, 8)]) {
      const facing = (tags: { barrier: string; height?: string }) =>
        bearing([seen, wall(3, tags), path(-2)]);
      expect(facing({ barrier: "fence" })).toBe(0);
      expect(facing({ barrier: "retaining_wall" })).toBe(0);
      expect(facing({ barrier: "wall", height: "1.1" })).toBe(0);
      expect(facing({ barrier: "wall" })).toBe(180);
      expect(facing({ barrier: "hedge" })).toBe(180);
      expect(facing({ barrier: "fence", height: "2" })).toBe(180);
    }
    // A path behind the fence still is not where one comes along.
    expect(bearing([wall(3, { barrier: "fence" }), path(4)])).toBe(180);
  });

  it("keeps its back to a railing it stands against, the river behind", () => {
    // WHY: it looks wrong at first, but of the mapped benches with a barrier
    // at hand and water behind it four in five look away from both.
    const river = line({ waterway: "river" }, [-50, 2], [50, 2]);
    expect(bearing([river, wall(1, { barrier: "fence" })])).toBe(180);
  });

  it("sees through under an open roof, but leans on its edge", () => {
    // WHY: a canopy stands on posts. A bench at its edge has the back wall of
    // a shelter behind it all the same, as the mapped ones show.
    for (const building of ["roof", "carport"]) {
      const canopy = (y: number) => line({ building }, [-9, y], [9, y]);
      const fountain = point({ amenity: "fountain" }, 0, 8);
      expect(bearing([fountain, canopy(3), path(-2)])).toBe(0);
      expect(bearing([canopy(3), path(5)])).toBe(0);
      expect(bearing([canopy(1), path(2)])).toBe(180);
      expect(bearing([canopy(3)])).toBe(180);
    }
  });

  it("does not turn its back on a statue for the sake of the path", () => {
    const statue = point({ historic: "memorial", memorial: "statue" }, 0, 3);
    expect(bearing([statue, path(-2)])).toBe(0);
    expect(bearing([statue])).toBe(0);
    // Beside the bench it leaves the path alone, and so does a plaque.
    const beside = point({ tourism: "artwork" }, 3, 0);
    expect(bearing([beside, path(-2)])).toBe(180);
    const plaque = point({ historic: "memorial", memorial: "plaque" }, 0, 3);
    expect(bearing([plaque, path(-2)])).toBe(180);
  });

  it("turns so that a bin near it stands at its side", () => {
    // WHY: of the bins within 3 m of a bench whose direction is mapped, 96 %
    // stand beside it, so a bin tells where the sides are.
    const items = (x: number, y: number) => [
      { position: { x: 0, y: 0 }, kind: "amenity=bench" },
      { position: { x, y }, kind: "amenity=waste_basket" },
    ];
    const turned = (x: number, y: number, features: OsmFeature[]) =>
      Math.round(
        (normalYaw(-facingYaws(items(x, y), features, frame)[0]!) * 180) /
          Math.PI,
      ) % 360;
    // The path is north, the bin too: east or west, the nearer to the path.
    expect(turned(0.5, 2, [path(4)])).toBe(284);
    expect(turned(2, 0.5, [path(4)])).toBe(0);
    expect(turned(0.5, 3.5, [path(4)])).toBe(0);
    // What it looks at counts more than the bin, which can move.
    const fountain = point({ amenity: "fountain" }, 0, 5);
    expect(turned(0.5, 2, [fountain])).toBe(0);
  });

  it("does not turn its back on a statue for the sake of a bin", () => {
    // WHY: square to a bin there are two ways, and the one nearer to the path
    // can be the one that has the statue behind it.
    const items = (sign: number) => [
      { position: { x: 0, y: 0 }, kind: "amenity=bench" },
      { position: { x: sign * 0.5, y: 2 }, kind: "amenity=waste_basket" },
    ];
    for (const [sign, east] of [
      [1, 104],
      [-1, 256],
    ] as const) {
      const statue = point({ tourism: "artwork" }, sign * 3, 0);
      const [yaw] = facingYaws(items(sign), [path(4), statue], frame);
      const compass = Math.round((normalYaw(-yaw!) * 180) / Math.PI);
      expect(compass).toBe(east);
    }
  });

  it("takes a point tagged as a building for no wall", () => {
    // WHY: an entry of a register can sit on the bench or beside it. It has no
    // outline, so nobody leans on it and nothing hides behind it.
    const register = (x: number, y: number) => point({ building: "yes" }, x, y);
    expect(bearing([register(0, 1), path(4)])).toBe(0);
    // Right on the item it was the nearest "wall", and hid the real one.
    expect(bearing([register(0, 0), house(1)])).toBe(180);
    const machine = "amenity=vending_machine";
    expect(bearing([register(0, 0), house(0.5)], machine)).toBe(180);
  });

  it("leaves everything but a bench as it was", () => {
    const place = [wall(1), path(4), point({ amenity: "fountain" }, 0, -3)];
    expect(bearing(place, "amenity=waste_basket")).toBe(0);
    expect(bearing(place, "historic=memorial")).toBe(0);
  });

  it("answers the same in any order of the features", () => {
    const place = [
      path(4),
      path(-4),
      wall(7),
      point({ amenity: "fountain" }, 5, 5),
      point({ amenity: "fountain" }, -5, 5),
    ];
    expect(bearing([...place].reverse())).toBe(bearing(place));
    expect(bearing([path(-4), path(4)])).toBe(bearing([path(4), path(-4)]));
  });
});

describe("the two layers that draw a bench", () => {
  it("agree, and both let a mapped direction win over the path", () => {
    const at = frame.toLatLng({ x: 0, y: 0 });
    const bench = (tags: Record<string, string>): OsmFeature => ({
      type: "node",
      id: 5,
      position: at,
      tags: { amenity: "bench", ...tags },
    });
    const yaws = (node: OsmFeature) => {
      const features = [path(-3), node];
      const [marker] = buildPoiMarkers(features, { frame });
      const [item] = buildStreetFurniture(features, {
        frame,
        window: { south: 49, west: 8, north: 50, east: 9 },
      });
      return [marker!.rotationY, normalYaw(item!.yawRad)];
    };
    for (const yaw of yaws(bench({}))) expect(yaw).toBeCloseTo(Math.PI);
    for (const yaw of yaws(bench({ direction: "90" }))) {
      expect(yaw).toBeCloseTo(1.5 * Math.PI);
    }
  });
});
