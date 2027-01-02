// @vitest-environment jsdom
import { Sprite } from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { describe, expect, it, vi } from "vitest";

import { LINE } from "../test-support/measured-line.js";
import { createMeasurementMarks } from "./measurement-marks.js";

/**
 * Why these tests matter: a line behind a splat or as pale as the wall is as
 * good as none, and labels that are not freed fill a phone's graphics memory
 * while a splat is renewed.
 */
const marksOf = () => {
  const marks = createMeasurementMarks();
  marks.set(1, [LINE]);
  marks.show([1]);
  const all = () => marks.group.children.flatMap((g) => g.children);
  return {
    ...{ marks, all },
    lines: () => all().filter((m) => m instanceof LineSegments2),
    sprites: () => all().filter((m) => m instanceof Sprite),
  };
};

describe("the marks of measured lines", () => {
  it("draw a dark edge under each line, over whatever is in front", () => {
    const { lines, sprites } = marksOf();
    const [edge, line] = lines();
    expect(lines()).toHaveLength(2);
    expect(edge!.material.linewidth).toBeGreaterThan(line!.material.linewidth);
    expect(edge!.material.color.getHex()).toBeLessThan(0x202020);
    // The splats are at 0.
    expect(edge!.renderOrder).toBeGreaterThan(0);
    expect(line!.renderOrder).toBeGreaterThan(edge!.renderOrder);
    for (const { material } of [...lines(), ...sprites()])
      expect(material.depthTest).toBe(false);
  });

  it("say the length in the middle of its line", () => {
    const { sprites } = marksOf();
    const label = sprites().find((s) => s.name !== "");
    expect(label?.name).toBe("1.87 m ± 3 cm");
    expect(label?.position.toArray()).toEqual([0.935, 1, -3]);
    expect(sprites()).toHaveLength(3);
  });

  it("say an area's size in its middle", () => {
    const { marks, sprites } = marksOf();
    marks.set(1, [{ ...LINE, isClosed: true, areaM2: 0.27 }]);
    expect(sprites().map((s) => s.name)).toContain("0.27 m²");
  });

  it("keep their size on the screen, also those that come later", () => {
    const { marks, sprites } = marksOf();
    marks.fit(0.01);
    expect(sprites()[0]!.scale.y).toBeCloseTo(0.18);
    marks.set(2, [LINE]);
    for (const s of sprites()) expect(s.scale.y).toBeGreaterThan(0.1);
  });

  it("show only the stretches asked for", () => {
    const { marks } = marksOf();
    marks.set(2, [LINE]);
    const seen = () => marks.group.children.map((g) => g.visible);
    marks.show([2]);
    expect(seen()).toEqual([false, true]);
    marks.show([]);
    expect(seen()).toEqual([false, false]);
  });

  it("let go of all that was theirs", () => {
    const { marks, lines, sprites } = marksOf();
    const gone = vi.fn();
    const label = sprites().find((s) => s.name !== "")!;
    label.material.addEventListener("dispose", gone);
    label.material.map!.addEventListener("dispose", gone);
    lines()[0]!.geometry.addEventListener("dispose", gone);
    marks.set(1, []);
    expect(gone).toHaveBeenCalledTimes(3);
    expect(marks.group.children).toEqual([]);
    marks.dispose();
  });
});
