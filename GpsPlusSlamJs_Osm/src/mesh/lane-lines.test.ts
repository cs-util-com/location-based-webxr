import { describe, expect, it } from "vitest";

import {
  BOX,
  trianglesOf,
  wayOf,
  nodeOf,
  FRAME,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { addLaneLines } from "./lane-lines.js";
import { NEAR_BLOCK_FIELDS, NearDetailBuilder } from "./near-details.js";
import { LANE_GREEN, LANE_RED } from "./road-habits.js";

const WHITE = 0xffffff;
const YELLOW = 0xd08a14;

/** The same features, moved to another place on Earth. */
function movedTo(
  features: readonly OsmFeature[],
  origin: { lat: number; lng: number },
) {
  const frame = enuFrameAt(origin);
  const move = (p: { lat: number; lng: number }) =>
    frame.toLatLng(FRAME.toEnu(p));
  const moved = features.map((one): OsmFeature =>
    one.type === "node"
      ? { ...one, position: move(one.position) }
      : one.type === "way"
        ? { ...one, geometry: one.geometry.map(move) }
        : one,
  );
  return { frame, moved };
}

/** The paint of `features` at a place: its triangles with middle and colour. */
function paintAt(
  features: readonly OsmFeature[],
  origin = { lat: 52.5, lng: 13.4 },
) {
  const { frame, moved } = movedTo(features, origin);
  const out = new NearDetailBuilder();
  const counts = addLaneLines(out, moved, {
    frame,
    box: BOX,
    roadLiftM: 0.08,
    line: WHITE,
  });
  const built = out.build();
  // WHY: a page without its roads hides what is marked as lying on one. A line
  // without the mark would stay on the bare ground.
  for (let b = 0; b < built.blocks.length; b += NEAR_BLOCK_FIELDS) {
    expect(built.blocks[b + 5]).toBe(1);
  }
  const faces = trianglesOf(built).map(({ corners, rgb, up }) => ({
    rgb,
    up,
    corners,
    x: corners.reduce((sum, c) => sum + c.x, 0) / 3,
    y: corners.reduce((sum, c) => sum + c.y, 0) / 3,
  }));
  return { ...counts, faces };
}

const LONDON = { lat: 51.507, lng: -0.128 };
const NEW_YORK = { lat: 40.71, lng: -74.01 };

const road = (tags: Record<string, string>, id = 1) =>
  wayOf(id, { highway: "primary", ...tags }, [
    [-100, 0],
    [0, 0],
    [100, 0],
  ]);
const CROSS = wayOf(9, { highway: "primary", lane_markings: "no" }, [
  [0, -50],
  [0, 0],
  [0, 50],
]);
const LIGHT = nodeOf(50, { highway: "traffic_signals" }, [0, 0]);

describe("addLaneLines", () => {
  // Why this test matters: a line down the middle of a lane, or one lane too
  // many, is what people notice first.
  it("parts the lanes where they meet", () => {
    const { faces, dashes } = paintAt([road({ oneway: "yes", lanes: "3" })]);
    expect(dashes).toBeGreaterThan(20);
    const rows = new Set(faces.map(({ y }) => Math.round(y * 2) / 2));
    expect([...rows].sort((a, b) => a - b)).toEqual([-1.5, 1.5]);
  });

  // Why this test matters: the page paints only what faces up.
  it("faces up, and is the same twice", () => {
    const features = [
      road({ lanes: "4", "turn:lanes:forward": "left|right" }),
      CROSS,
      LIGHT,
    ];
    const first = paintAt(features);
    expect(first.faces.every(({ up }) => up > 0)).toBe(true);
    expect(paintAt(features)).toEqual(first);
  });

  // Why this test matters: a junction is open asphalt, and lines through it
  // would lead cars into one another.
  it("leaves a junction free", () => {
    const { faces } = paintAt([road({ lanes: "2" }), CROSS]);
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.filter(({ x }) => Math.abs(x) < 3.5)).toEqual([]);
  });

  // Why this test matters: where two carriageways cross two others the short
  // ways between them are one open junction, and nobody paints lanes there.
  it("paints no lanes between the carriageways of a junction", () => {
    const second = wayOf(10, { highway: "primary", lane_markings: "no" }, [
      [24, -50],
      [24, 0],
      [24, 50],
    ]);
    const through = wayOf(1, { highway: "primary", lanes: "2" }, [
      [-100, 0],
      [0, 0],
      [24, 0],
      [100, 0],
    ]);
    const { faces } = paintAt([through, CROSS, second]);
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.filter(({ x }) => x > 0 && x < 24)).toEqual([]);
  });

  // Why this test matters: cars that keep to the left stop on the left. One
  // rule has to hold for both, from the place alone.
  it("stops cars on the side their country drives on", () => {
    const features = [road({ lanes: "2" }), CROSS, LIGHT];
    const sideOfEastbound = (origin: { lat: number; lng: number }) => {
      const { faces, stops } = paintAt(features, origin);
      // Both ways of both streets.
      expect(stops).toBe(4);
      const line = faces.filter(
        ({ x, y }) => x < -3.4 && x > -4.6 && Math.abs(y) > 0.3,
      );
      expect(line.length).toBeGreaterThan(0);
      return new Set(line.map(({ y }) => Math.sign(y)));
    };
    expect(sideOfEastbound({ lat: 52.5, lng: 13.4 })).toEqual(new Set([-1]));
    expect(sideOfEastbound(LONDON)).toEqual(new Set([1]));
  });

  // Why this test matters: yellow between the ways and white between lanes of
  // one way is the whole language of an American road.
  it("paints the line between the ways in the colour of the country", () => {
    const four = [road({ lanes: "4" })];
    const american = paintAt(four, NEW_YORK).faces;
    const middle = american.filter(({ y }) => Math.abs(y) < 0.5);
    expect(new Set(middle.map(({ rgb }) => rgb))).toEqual(new Set([YELLOW]));
    const between = american.filter(({ y }) => Math.abs(Math.abs(y) - 3) < 0.3);
    expect(new Set(between.map(({ rgb }) => rgb))).toEqual(new Set([WHITE]));
    expect(new Set(paintAt(four).faces.map(({ rgb }) => rgb))).toEqual(
      new Set([WHITE]),
    );
  });

  // Why this test matters: a coloured lane is the largest thing painted; it
  // has to lie at the kerb its country rides on and in its colour.
  it("colours cycle and bus lanes", () => {
    const tags = { lanes: "2", "cycleway:both": "lane" };
    const green = paintAt([road(tags)], NEW_YORK).faces.filter(
      ({ rgb }) => rgb === LANE_GREEN,
    );
    expect(green.length).toBeGreaterThan(1);
    expect(green.every(({ y }) => Math.abs(y) > 1.7)).toBe(true);
    const plain = paintAt([road(tags)]).faces;
    expect(plain.every(({ rgb }) => rgb === WHITE)).toBe(true);
    const bus = { oneway: "yes", lanes: "2", "lanes:bus": "1" };
    const red = paintAt([road(bus)], LONDON).faces.filter(
      ({ rgb }) => rgb === LANE_RED,
    );
    expect(red.length).toBeGreaterThan(1);
    expect(red.every(({ y }) => y > 0)).toBe(true);
  });

  // Why this test matters: a surface of setts or gravel has no paint, and a
  // road nobody knows the lanes of gets no guess.
  it("paints nothing where nothing is certain", () => {
    const unsure: Record<string, string>[] = [
      { highway: "residential" },
      { highway: "residential", lanes: "2" },
      { lanes: "2", surface: "sett" },
      { lanes: "4", lane_markings: "no" },
    ];
    for (const tags of unsure) {
      expect(paintAt([road(tags)]).faces).toEqual([]);
    }
  });

  // Why this test matters: cars read an arrow before they stop, each lane its
  // own; behind the junction it would tell nobody anything.
  it("puts arrows before the junction, in their lane", () => {
    const features = [
      road({ oneway: "yes", lanes: "2", "turn:lanes": "left|right" }),
      CROSS,
      LIGHT,
    ];
    const { arrows, faces } = paintAt(features);
    expect(arrows).toBeGreaterThan(2);
    const plain = paintAt([road({ oneway: "yes", lanes: "2" }), CROSS, LIGHT]);
    expect(faces.length).toBeGreaterThan(plain.faces.length);
    const arrowsBefore = faces.filter(
      ({ x, y }) => x > -12 && x < -5 && Math.abs(Math.abs(y) - 1.5) < 1.2,
    );
    expect(arrowsBefore.length).toBeGreaterThan(4);
  });

  // Why this test matters: outside the box nothing is built; otherwise every
  // build would pay for the whole map.
  it("builds inside the box only", () => {
    const far = wayOf(1, { highway: "primary", lanes: "4" }, [
      [5000, 0],
      [5100, 0],
    ]);
    expect(paintAt([far]).faces).toEqual([]);
  });
});
