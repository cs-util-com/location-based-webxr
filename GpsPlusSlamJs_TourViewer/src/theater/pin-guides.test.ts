/**
 * Why these tests matter: a person decides by the rings and the dotted way
 * where a figure goes. A way that is drawn for a figure that stands, or a
 * ring that stays when the scene plays, says something that is not so.
 */
import type { InstancedMesh, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import {
  createPinGuides,
  DOTS_M,
  dotsOf,
  type GuideColours,
  type Guides,
} from "./pin-guides";

const COLOURS: GuideColours = {
  ...{ pin: "#ff0000", free: "#ffffff", ask: "#00ff00" },
  ...{ way: "#0000ff", acted: "#808080" },
};
const guides = (over: Partial<Guides> = {}): Guides => ({
  selected: { feet: [1, 0.4, 2], tallM: 0.3, isPin: false },
  ...{ asked: [], way: [], acted: [] },
  ...over,
});
type Drawn = ReturnType<typeof createPinGuides>;
const rings = ({ object }: Drawn) =>
  object.children.filter(
    (o): o is Mesh<never, MeshBasicMaterial> => o.name === "ring" && o.visible,
  );
const colours = (drawn: Drawn) =>
  rings(drawn).map((ring) => `#${ring.material.color.getHexString()}`);

describe("the dots of a way", () => {
  it("lie equally far apart along it, whatever its points are", () => {
    const way = [0, 0.01, 0.3, 0.31, 1].map(
      (x) => [x, 0, 0] as [number, number, number],
    );
    const dots = dotsOf(way);
    expect(dots).toHaveLength(1 + Math.floor(1 / DOTS_M));
    dots.forEach(([x], i) => expect(x).toBeCloseTo(i * DOTS_M, 9));
  });

  it("are one where the figure stands, and none without a way", () => {
    expect(dotsOf([])).toEqual([]);
    const still = Array.from({ length: 50 }, () => [1, 0, 1] as const);
    expect(dotsOf(still.map((p) => [...p]))).toEqual([[1, 0, 1]]);
  });

  it("end somewhere, however long the way is", () => {
    expect(
      dotsOf([
        [0, 0, 0],
        [5000, 0, 0],
      ]).length,
    ).toBeLessThan(1000);
  });
});

describe("what is drawn around a figure at hand", () => {
  it("is a ring on what it stands on, other on a pin", () => {
    const drawn = createPinGuides(COLOURS);
    drawn.show(guides());
    const [ring] = rings(drawn);
    const [x, y, z] = ring!.position.toArray();
    expect([x, z]).toEqual([1, 2]);
    expect(y).toBeCloseTo(0.412, 9);
    expect(colours(drawn)).toEqual([COLOURS.free]);
    drawn.show(
      guides({ selected: { feet: [0, 0, 0], tallM: 1.7, isPin: true } }),
    );
    expect(colours(drawn)).toEqual([COLOURS.pin]);
  });

  it("marks those who can be looked at, only while that is asked", () => {
    const drawn = createPinGuides(COLOURS);
    const asked = [
      { feet: [3, 0, 0] as [number, number, number], tallM: 1.7 },
      { feet: [4, 0, 0] as [number, number, number], tallM: 1.7 },
    ];
    drawn.show(guides({ asked }));
    expect(colours(drawn)).toEqual([COLOURS.free, COLOURS.ask, COLOURS.ask]);
    drawn.show(guides());
    expect(colours(drawn)).toEqual([COLOURS.free]);
  });

  it("shows both ways, and nothing at all when nobody is at hand", () => {
    const drawn = createPinGuides(COLOURS);
    const line = (z: number): [number, number, number][] => [
      [0, 0, z],
      [0.8, 0, z],
    ];
    const count = (name: string) =>
      (drawn.object.getObjectByName(name) as InstancedMesh).count;
    drawn.show(guides({ way: line(0), acted: line(1) }));
    expect(count("way")).toBeGreaterThan(8);
    expect(count("acted way")).toBe(count("way"));
    drawn.show(guides({ way: line(0) }));
    expect(count("acted way")).toBe(0);
    drawn.show(null);
    expect(drawn.object.visible).toBe(false);
  });
});
