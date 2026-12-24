/**
 * Why these tests matter: a figure that vanishes after its last word leaves
 * the others talking to nobody, and one that jumps to where its next take
 * begins breaks the scene.
 */
import { describe, expect, it } from "vitest";
import { createActorPath, type PathTake } from "./actor-path";
import type { PlacedFigure } from "./figure-place";

const HEAD_M = 1.36;
/** A take that goes from `x` a metre a second, for two seconds. */
const takeOf = (
  startS: number,
  x: number,
  over: Partial<PathTake> = {},
): PathTake => ({
  takeId: `take-${startS}`,
  startS,
  lengthS: 2,
  isDraft: false,
  media: {
    placedAt: (t) => ({
      feet: [x + t, 0, 0],
      head: { position: [0, HEAD_M, 0], rotation: [0, 0, 0, 1] },
    }),
    mouthAt: () => "talk-a",
    quiet: [],
  },
  ...over,
});
const xOf = (one: { placed: PlacedFigure } | null): number =>
  one!.placed.feet[0];

describe("the figure of an actor", () => {
  it("is there from the start of its first take to the end of the scene", () => {
    const path = createActorPath([takeOf(4, 0)], HEAD_M);
    expect(path.at(3.99)).toBeNull();
    expect(path.at(4)!.mouth).toBe("talk-a");
    expect(xOf(path.at(5))).toBe(1);
    expect(path.at(500)).toMatchObject({ mouth: "idle" });
    expect(xOf(path.at(500))).toBeCloseTo(2, 9);
  });

  it("goes over to its next take shortly before it", () => {
    const path = createActorPath([takeOf(20, 5), takeOf(0, 0)], HEAD_M);
    expect(xOf(path.at(19.39))).toBeCloseTo(2, 9);
    expect(xOf(path.at(19.7))).toBeCloseTo(3.5, 9);
    // Nobody walks that way: it jumps.
    expect(path.at(19.7)!.placed.feet[1]).toBeGreaterThan(0.05);
    expect(xOf(path.at(20))).toBe(5);
  });

  it("stays on the ground when its next take begins where it stands", () => {
    const path = createActorPath([takeOf(0, 0), takeOf(9, 2.05)], HEAD_M);
    for (let t = 2; t < 9; t += 0.1) {
      expect(path.at(t)!.placed.feet[1]).toBe(0);
    }
    expect(xOf(path.at(8.5))).toBeCloseTo(2.025, 9);
  });

  it("goes over within a shorter pause", () => {
    const path = createActorPath([takeOf(0, 0), takeOf(2.4, 5)], HEAD_M);
    expect(xOf(path.at(2))).toBe(2);
    expect(xOf(path.at(2.2))).toBeCloseTo(3.5, 1);
    expect(xOf(path.at(2.4))).toBe(5);
  });

  it("is in the later one of two takes that touch", () => {
    const path = createActorPath([takeOf(0, 0), takeOf(2, 5)], HEAD_M);
    expect(xOf(path.at(2))).toBe(5);
  });

  it("says since when it is there", () => {
    // Why this test matters: who looks at it begins to turn there.
    const [first, later] = [takeOf(4, 0), takeOf(9, 0)];
    expect(createActorPath([later, first], HEAD_M).fromS).toBe(4);
    const draft = takeOf(4, 0, { isDraft: true });
    expect(createActorPath([draft, later], HEAD_M).fromS).toBe(-Infinity);
    expect(createActorPath([], HEAD_M).fromS).toBe(Infinity);
  });

  it("does not look into the recording again while it stands about", () => {
    let looks = 0;
    const { media } = takeOf(0, 0);
    const placedAt = (t: number) => {
      looks += 1;
      return media.placedAt(t);
    };
    const take = takeOf(1, 0, { media: { ...media, placedAt } });
    const path = createActorPath([take], HEAD_M);
    looks = 0;
    expect(xOf(path.at(100))).toBeCloseTo(2, 9);
    expect(looks).toBe(0);
  });

  it("is seen before a take that nobody decided about", () => {
    // Why this test matters: the person taps the strip before the take they
    // just made and sees an empty stage.
    const path = createActorPath([takeOf(4, 1, { isDraft: true })], HEAD_M);
    expect(xOf(path.at(0))).toBeCloseTo(1, 9);
    expect(path.at(0)!.mouth).toBe("idle");
  });

  it("stands on the sofa in all its takes once it was put there", () => {
    const pin = {
      atS: 1,
      shift: [0, 0.45, 0] as const,
      turn: 0,
      size: 1,
      nod: 0,
      roll: 0,
      lookAt: null,
    };
    const base = { ...pin, takeId: "take-0", around: [1, 0, 0] as const };
    const takes = [takeOf(0, 0), takeOf(6, 0)];
    const path = createActorPath(takes, HEAD_M, base);
    for (const t of [0, 1, 2, 4, 7, 30]) {
      expect(path.at(t)!.placed.feet[1]).toBeGreaterThanOrEqual(0.45);
    }
    expect(xOf(path.at(1))).toBe(1);
    // A pin that lies in the pause after a take is one of that take.
    const [first] = takes;
    const later = { ...first!, pins: [{ ...pin, atS: 4 }] };
    const moved = createActorPath([later], HEAD_M, null);
    expect(moved.at(4)!.placed.feet[1]).toBeCloseTo(0.45, 9);
  });

  it("is not there when no phone knew its place, and passes such a take", () => {
    const { media } = takeOf(0, 0);
    const blind = takeOf(1, 0, { media: { ...media, placedAt: () => null } });
    expect(createActorPath([blind], HEAD_M).at(2)).toBeNull();
    expect(createActorPath([], HEAD_M).at(2)).toBeNull();
    const path = createActorPath([blind, takeOf(4, 0)], HEAD_M);
    expect(path.at(3)).toBeNull();
    expect(xOf(path.at(4))).toBe(0);
  });
});
