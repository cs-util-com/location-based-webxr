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
    expect(bearing([house(2), path(4)])).toBe(0);
  });

  it("lets a machine or board against a wall try the wall first", () => {
    const beside = [house(FACING_WALL_M - 0.5), path(4)];
    expect(bearing(beside, "amenity=vending_machine")).toBe(180);
    expect(bearing(beside, "tourism=information")).toBe(180);
    expect(bearing(beside, "amenity=bench")).toBe(0);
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
