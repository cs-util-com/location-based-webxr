/**
 * Why these tests matter: a figure stands on what this says. A floor that is
 * found below a table lets it sink into a chair, and a table that nobody is on
 * lifts it off the floor.
 */
import { describe, expect, it } from "vitest";
import { boxesOf } from "./made-room";
import { roomAround } from "./room-around";
import { createRoomMesh } from "./room-mesh";

/** A table from x 1 to 2, its top at 0.7; nothing else was seen. */
const TABLE = createRoomMesh(
  boxesOf([{ from: [1, 0.65, -1], to: [2, 0.7, 1] }]),
);
const LAMP = createRoomMesh(
  boxesOf([{ from: [-1, 2.2, -1], to: [1, 2.3, 1] }]),
);

describe("what is below a figure", () => {
  it("is the mesh, then what is seen below the hand, then the floor", () => {
    const hand = [1.4, 0.8, 0] as const;
    const all = roomAround({ mesh: TABLE, belowY: 0.45, hand });
    expect(all.topAt(1.5, 0, 0.9)).toBeCloseTo(0.7);
    expect(all.groundAt(1.5, 0, 0.9)).toBe("mesh");
    const none = roomAround({ mesh: null, belowY: 0.45, hand });
    expect([none.topAt(1.5, 0, 0.9), none.groundAt(1.5, 0, 0.9)]).toEqual([
      0.45,
      "hit",
    ]);
    // It is one surface below one hand, and no plane through the whole room.
    expect(none.groundAt(2.4, 0, 0.9)).toBe("floor");
    const bare = roomAround({ mesh: null, belowY: null, hand });
    expect([bare.topAt(1.5, 0, 0.9), bare.groundAt(1.5, 0, 0.9)]).toEqual([
      0,
      "floor",
    ]);
  });

  it("is not the floor of the stage within a chair or below a table", () => {
    // Why this test matters: a chair whose mesh comes late lets the figure
    // out on its top only while nothing is known below that.
    const hand = [1.5, 0.3, 0] as const;
    const low = roomAround({ mesh: TABLE, belowY: 0, hand });
    expect(low.topAt(1.5, 0, 0.1)).toBeNull();
    expect(low.groundAt(0, 0, 0.1)).toBe("floor");
  });

  it("is the floor when the hand is below what the phone sees there", () => {
    const hand = [0, 0.2, 0] as const;
    const under = roomAround({ mesh: null, belowY: 0.7, hand });
    expect(under.groundAt(0, 0, 0.3)).toBe("floor");
  });

  it("is a surface below the stage when that is seen", () => {
    const down = roomAround({ mesh: null, belowY: -0.3, hand: [0, 0, 0] });
    expect(down.topAt(0, 0, 0.1)).toBe(-0.3);
    // The floor is not put over somebody who is down there.
    const lost = roomAround({ mesh: null, belowY: null, hand: [0, 0, 0] });
    expect(lost.topAt(0, 0, -0.2)).toBeNull();
  });

  it("is still found below a lamp", () => {
    // Why this test matters: a mesh far over the hand says nothing of the
    // floor, and a figure without one hangs in the air.
    const hand = [0, 0.3, 0] as const;
    const lit = roomAround({ mesh: LAMP, belowY: 0.1, hand });
    expect(lit.groundAt(0, 0, 0.3)).toBe("hit");
  });
});

it("has sides only where the mesh has them", () => {
  const hand = [1.5, 0.3, 0] as const;
  const at = [1.5, 0.3, 0] as const;
  const bare = roomAround({ mesh: null, belowY: 0.45, hand });
  expect(bare.insideTop(at, 1)).toBeNull();
  expect(bare.firstAbove(at, 1)).toBeNull();
  expect(bare.wallBetween([0.9, 0.67, 0], [1.1, 0.67, 0])).toBeNull();
  expect(bare.hasCeiling(1.5, 0, 0, 1)).toBe(false);
  const all = roomAround({ mesh: TABLE, belowY: null, hand });
  expect(all.firstAbove(at, 1)).toBeCloseTo(0.65);
  expect(all.wallBetween([0.9, 0.67, 0], [1.1, 0.67, 0])).toEqual([-1, 0]);
  expect(all.hasCeiling(1.5, 0, 0, 1)).toBe(true);
});
