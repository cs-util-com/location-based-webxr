/**
 * Why these tests matter: a figure at the other end of the room is a few
 * pixels wide, one that stands behind another is nearly covered, and one that
 * was just acted stands where the person still is: too near to be seen whole.
 * Whoever cannot be hit cannot be corrected.
 */
import { describe, expect, it } from "vitest";
import { phoneView, type PhoneStand } from "../ar-edit/ar-test-view";
import { projectToScreen, type ArView } from "../ar-edit/ar-view";
import { figuresAt, nextOf, type StandingFigure } from "./figure-pick";

const TALL = { king: 1.7, jester: 1.7, squirrel: 0.3 };
type Who = keyof typeof TALL;
const standing = (actorId: Who, x = 0, z = 0, y = 0): StandingFigure => ({
  actorId,
  feet: [x, y, z],
  tallM: TALL[actorId],
  isStout: actorId === "squirrel",
});
/** Where a point `upM` above the feet is drawn. */
const drawn = (
  view: ArView,
  { feet: [x, y, z] }: StandingFigure,
  upM: number,
) => projectToScreen(view, { x, y: y + upM, z });
const beside = (at: { x: number; y: number }, x: number, y = 0) => ({
  x: at.x + x,
  y: at.y + y,
});
const isOnGlass = (
  { widthPx, heightPx }: ArView,
  at: { x: number; y: number } | null,
): boolean =>
  at !== null && Math.min(at.x, at.y, widthPx - at.x, heightPx - at.y) >= 0;

describe("a finger on the picture", () => {
  it("means nobody beside the figures", () => {
    const view = phoneView({ z: 3 });
    const king = standing("king");
    const middle = drawn(view, king, 0.9)!;
    expect(figuresAt(view, [], middle)).toEqual([]);
    expect(figuresAt(view, [king], middle)).toEqual(["king"]);
    expect(figuresAt(view, [king], beside(middle, 70))).toEqual(["king"]);
    expect(figuresAt(view, [king], beside(middle, 120))).toEqual([]);
  });

  it.each([-21, 0, 21])("hits one that is seen tiny, %d px beside it", (by) => {
    const view = phoneView({ z: 12, pitchDeg: 5 });
    const far = standing("squirrel");
    const middle = drawn(view, far, 0.15)!;
    const [foot, top] = [drawn(view, far, 0)!, drawn(view, far, 0.3)!];
    expect(foot.y - top.y).toBeLessThan(20);
    expect(figuresAt(view, [far], beside(middle, by))).toEqual(["squirrel"]);
    expect(figuresAt(view, [far], beside(middle, 0, by))).toEqual(["squirrel"]);
  });

  it("means the smaller one of two that cover each other", () => {
    const view = phoneView({ z: 2 });
    const near = standing("king");
    const far = standing("jester", 0.1, -6);
    const at = drawn(view, far, 1)!;
    for (const all of [
      [near, far],
      [far, near],
    ]) {
      expect(figuresAt(view, all, at)).toEqual(["jester", "king"]);
      expect(figuresAt(view, all, drawn(view, near, 0.4)!)).toEqual(["king"]);
    }
  });

  // Why this test matters: a take begins and ends with the figure right under
  // the phone. Its feet or its head are behind the picture then, and it was
  // not found at all, wherever the finger was.
  it.each([0.05, 0.3, 0.5, 0.7, 1, 1.5, 3])(
    "means whoever is seen, however near: %d m",
    (z) => {
      const king = standing("king");
      const ups = Array.from({ length: 18 }, (_, i) => i / 10);
      const seen = [1, 1.2, 1.6].flatMap((eyeM) =>
        [-60, -30, 0, 30, 60, 80].flatMap((pitchDeg) => {
          const view = phoneView({ z, eyeM, pitchDeg } satisfies PhoneStand);
          return ups
            .map((up) => ({ view, at: drawn(view, king, up) }))
            .filter((one) => isOnGlass(one.view, one.at));
        }),
      );
      const missed = seen.filter(
        ({ view, at }) => figuresAt(view, [king], at!).length === 0,
      );
      expect(missed).toEqual([]);
      expect(seen.length).toBeGreaterThan(15);
    },
  );

  it("never means one who is behind the phone", () => {
    const view = phoneView({ z: -1, pitchDeg: 0 });
    const at = { x: 206, y: 600 };
    expect(figuresAt(view, [standing("king")], at)).toEqual([]);
    expect(figuresAt(view, [standing("king", 0, -3)], at)).toEqual(["king"]);
  });
});

describe("a further tap at the same place", () => {
  // Why this test matters: three takes from one spot give three figures in one
  // another, and each has to be reached to be drawn out.
  it("takes the next one, and the first again after the last", () => {
    const view = phoneView({ z: 2 });
    const all = [
      standing("king"),
      standing("jester", 0.05),
      standing("squirrel", 0, -0.1),
    ];
    const meant = figuresAt(view, all, drawn(view, all[2]!, 0.2)!);
    expect(meant).toHaveLength(3);
    const first = nextOf(meant, null)!;
    const second = nextOf(meant, first)!;
    const third = nextOf(meant, second)!;
    expect(first).toBe("squirrel");
    expect(new Set([first, second, third]).size).toBe(3);
    expect(nextOf(meant, third)).toBe(first);
  });

  it("stays with the only one, and takes the first where the last was not", () => {
    expect(nextOf(["king"], "king")).toBe("king");
    expect(nextOf(["jester", "king"], "squirrel")).toBe("jester");
    expect(nextOf([], "king")).toBe(null);
  });
});
