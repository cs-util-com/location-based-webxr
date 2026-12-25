/**
 * Why these tests matter: a figure at the other end of the room is a few
 * pixels wide, and one that stands behind another is nearly covered. Whoever
 * cannot be hit cannot be corrected.
 */
import { describe, expect, it } from "vitest";
import { pickFigure, type SeenFigure } from "./figure-pick";

const seen = (
  actorId: string,
  x: number,
  footY: number,
  tall: number,
): SeenFigure => ({
  actorId,
  foot: { x, y: footY },
  top: { x, y: footY - tall },
  isStout: actorId === "squirrel",
});

describe("a finger on the picture", () => {
  it("means nobody beside the figures", () => {
    expect(pickFigure([], { x: 0, y: 0 })).toBe(null);
    const king = seen("king", 200, 600, 400);
    expect(pickFigure([king], { x: 320, y: 400 })).toBe(null);
    expect(pickFigure([king], { x: 270, y: 400 })).toBe("king");
  });

  it.each([-21, 0, 21])("hits one that is seen tiny, %d px beside it", (by) => {
    const far = seen("squirrel", 200, 400, 6);
    expect(pickFigure([far], { x: 200 + by, y: 397 })).toBe("squirrel");
    expect(pickFigure([far], { x: 200, y: 397 + by })).toBe("squirrel");
  });

  it("means the smaller one of two that cover each other", () => {
    const near = seen("king", 200, 700, 500);
    const far = seen("jester", 215, 500, 90);
    for (const all of [
      [near, far],
      [far, near],
    ]) {
      expect(pickFigure(all, { x: 212, y: 450 })).toBe("jester");
      expect(pickFigure(all, { x: 200, y: 260 })).toBe("king");
    }
  });

  it("stays with the one at hand where both may be meant", () => {
    const near = seen("king", 200, 700, 500);
    const far = seen("jester", 215, 500, 90);
    const at = { x: 212, y: 450 };
    expect(pickFigure([near, far], at, "king")).toBe("king");
    expect(pickFigure([near, far], at, "squirrel")).toBe("jester");
  });
});
