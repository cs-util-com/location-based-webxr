import { describe, expect, it } from "vitest";

import {
  areaOf,
  BOX,
  FRAME,
  groundOf,
  nodeOf,
  rectOf,
  trianglesOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { NearDetailBuilder } from "./near-details.js";
import { addSportsMarks, fitRect } from "./sports-marks.js";

const WHITE = 0xffffff;

function marks(
  features: readonly OsmFeature[],
  groundHeightM?: ReturnType<typeof groundOf>,
) {
  const out = new NearDetailBuilder();
  const drawn = addSportsMarks(out, features, {
    frame: FRAME,
    box: BOX,
    line: WHITE,
    ...(groundHeightM && { groundHeightM }),
  });
  const triangles = trianglesOf(out.build());
  return { drawn, triangles, lines: triangles.filter((t) => t.rgb === WHITE) };
}

const pitch = (sport: string, more: Record<string, string> = {}) => ({
  leisure: "pitch",
  sport,
  ...more,
});

describe("fitRect", () => {
  // Why this test matters: the whole field is drawn in this rectangle's
  // direction; a few degrees off and every line leaves the grass.
  it("finds a turned field's axis, sides and middle", () => {
    const field = rectOf(1, {}, [100, 60], 27);
    const ring = field.geometry.slice(1).map((p) => FRAME.toEnu(p));
    const rect = fitRect(ring)!;
    expect(rect.length).toBeCloseTo(100, 3);
    expect(rect.width).toBeCloseTo(60, 3);
    expect(rect.fill).toBeCloseTo(1, 4);
    expect(Math.hypot(rect.centre.x, rect.centre.y)).toBeLessThan(1e-3);
    const angle = (Math.atan2(rect.u.y, rect.u.x) * 180) / Math.PI;
    expect((angle + 360) % 180).toBeCloseTo(27, 3);
  });

  // Why this test matters: a cemetery's rows follow this direction. Two edges
  // of a rectangle fit equally well, and the last digits of its coordinates
  // follow the scene's origin: decided by them, the rows would turn, and
  // nearly every stone move, with the place where the page was opened.
  it("takes the same edge wherever the ring lies", () => {
    const changed: number[] = [];
    for (let degrees = 1; degrees < 90; degrees += 1) {
      const [c, s] = [degrees, degrees + 90].map((d) =>
        Math.cos((d * Math.PI) / 180),
      );
      const directionAt = (east: number, north: number) =>
        fitRect(
          [
            [0, 0],
            [100, 0],
            [100, 60],
            [0, 60],
          ].map(([x, y]) => ({
            x: east + x! * c! + y! * s!,
            y: north - x! * s! + y! * c!,
          })),
        )!.u;
      const here = directionAt(0, 0);
      const moved = [
        [812.3, -455.7],
        [-1300.1, 640.9],
        [77.7, 2100.3],
      ].map(([east, north]) => directionAt(east!, north!));
      if (moved.some((u) => Math.hypot(u.x - here.x, u.y - here.y) > 1e-6)) {
        changed.push(degrees);
      }
    }
    expect(changed).toEqual([]);
  });

  // Why this test matters: the tolerance for equal edges must not keep an edge
  // that fits worse only because it comes first.
  it("still takes a later edge that fits a little better", () => {
    const rect = fitRect([
      { x: 0, y: 0 },
      { x: 100, y: 0.1 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ])!;
    expect(Math.abs(rect.u.y)).toBeLessThan(1e-9);
  });
});

describe("addSportsMarks", () => {
  // Why this test matters: lines past the edge of the field lie on a street
  // or in a hedge, at every size and in every direction.
  it.each([
    ["soccer", [104, 68]],
    ["soccer", [42, 22]],
    ["tennis", [36, 18]],
    ["tennis", [54, 36]],
    ["basketball", [30, 17]],
    ["basketball", [15, 14]],
  ] as const)("keeps the lines of %s inside a field of %o", (sport, size) => {
    const { drawn, lines } = marks([rectOf(1, pitch(sport), size, 33)]);
    expect(drawn).toBe(1);
    expect(lines.length).toBeGreaterThan(20);
    const [c, s] = [Math.cos(0.57596), Math.sin(0.57596)];
    for (const { corners, up } of lines) {
      if (up < 0.001) continue;
      for (const { x, y } of corners) {
        expect(Math.abs(x * c + y * s)).toBeLessThan(size[0] / 2 + 0.1);
        expect(Math.abs(-x * s + y * c)).toBeLessThan(size[1] / 2 + 0.1);
      }
    }
  });

  // Why this test matters: several courts are often mapped as one ground; one
  // court stretched over all of them would be three times too large.
  it("draws as many tennis courts as fit side by side", () => {
    const courts = (size: readonly [number, number]) =>
      marks([rectOf(1, pitch("tennis"), size)]).lines.length;
    const one = courts([36, 18]);
    expect(courts([36, 34])).toBe(2 * one);
    expect(courts([54, 36])).toBe(3 * one);
  });

  // Why this test matters: a sport without lines here, a field that is no
  // rectangle, a hall and a roof keep their colour, or the lines would be
  // wrong, or hang in the air.
  it("leaves other sports, odd shapes, halls and roofs alone", () => {
    const l = areaOf(2, pitch("soccer"), [
      [0, 0],
      [90, 0],
      [90, 30],
      [40, 30],
      [40, 60],
      [0, 60],
    ]);
    const size = [100, 60] as const;
    for (const feature of [
      rectOf(1, pitch("cricket"), size),
      rectOf(1, { leisure: "pitch" }, size),
      l,
      rectOf(1, pitch("soccer", { indoor: "yes" }), size),
      rectOf(1, pitch("soccer", { layer: "2" }), size),
      rectOf(1, pitch("soccer", { building: "yes" }), size),
      rectOf(1, pitch("soccer"), [200, 150]),
      rectOf(1, pitch("tennis"), [12, 6]),
      nodeOf(1, pitch("soccer"), [0, 0]),
    ]) {
      const { drawn, triangles } = marks([feature]);
      expect([drawn, triangles.length]).toEqual([0, 0]);
    }
  });

  // Why this test matters: a field on a slope must carry its lines, goals and
  // nets with it; lines on a level plane would sink in at one end.
  it("follows the ground, and stands its goals on it", () => {
    const slope = (x: number, y: number) => x * 0.05 - y * 0.02;
    const { lines, triangles } = marks(
      [rectOf(1, pitch("soccer"), [100, 60])],
      groundOf(slope),
    );
    for (const { corners } of lines) {
      for (const { x, y, h } of corners) {
        expect(h - slope(x, y)).toBeCloseTo(0.05, 3);
      }
    }
    const over = triangles.flatMap((t) =>
      t.corners.map(({ x, y, h }) => h - slope(x, y)),
    );
    expect(Math.max(...over)).toBeCloseTo(2.44, 0);
    expect(Math.min(...over)).toBeGreaterThan(-0.05);
  });
});
