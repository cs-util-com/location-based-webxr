/**
 * Why these tests matter: with an item selected, any finger anywhere on the
 * screen changes it, and there is no undo. A gesture that does two things,
 * jumps, or writes after it was broken off damages a tour without the person
 * knowing how.
 */
import { describe, expect, it } from "vitest";

import {
  DEFAULT_GESTURE_PARAMS,
  type ArItemPose,
  type GestureParams,
  type TouchTarget,
} from "./ar-gesture.js";
import { gesturePlayer } from "./ar-gesture-player.js";
import { phoneView } from "./ar-test-view.js";
import { groundUnder, projectToScreen } from "./ar-view.js";

const VIEW = phoneView();
const POSE: ArItemPose = { x: 0, z: -4, liftM: 0, headingDeg: 0, sizeM: 1 };
const play = (
  params: Partial<GestureParams> = {},
  pose: ArItemPose = POSE,
  view = VIEW,
) =>
  gesturePlayer({
    view,
    pose,
    params: { ...DEFAULT_GESTURE_PARAMS, ...params },
  });
/** Where the item's spot on the ground is drawn. */
const drawn = (pose: ArItemPose, y = 0) =>
  projectToScreen(VIEW, { x: pose.x, y, z: pose.z })!;
const EMPTY: TouchTarget = { part: null, itemId: null };

describe("one finger", () => {
  it("moves the item as far on the screen as the finger went, from anywhere", () => {
    const p = play();
    p.down(1, 60, 800);
    p.move([1, 60, 780]);
    const before = drawn(p.shown());
    p.move([1, 100, 730]);
    const now = drawn(p.shown());
    expect(now.x - before.x).toBeCloseTo(40, 6);
    expect(now.y - before.y).toBeCloseTo(-50, 6);
    p.up(1);
    expect(p.edits).toEqual([{ kind: "move", x: p.pose.x, z: p.pose.z }]);
  });

  it("starts from the item's place, with no jump by the way that told it from a tap", () => {
    const p = play();
    p.down(1, 200, 500);
    p.move([1, 200, 511]);
    expect(p.last.changing).toBeNull();
    p.move([1, 200, 530]);
    expect(p.last.changing).toBe("move");
    expect(p.shown()).toEqual(POSE);
  });

  it("keeps the last good place over the horizon and beyond 30 m, and takes it up again on the way back", () => {
    const p = play();
    p.down(1, 206, 600);
    p.move([1, 206, 580]);
    p.move([1, 206, 480]);
    const good = p.shown();
    expect(good).not.toEqual(POSE);
    p.move([1, 206, 40]);
    expect(p.shown()).toEqual(good);
    p.move([1, 206, 480]);
    expect(p.shown().z).toBeCloseTo(good.z, 6);
    p.move([1, 206, 580]);
    expect(p.shown().z).toBeCloseTo(POSE.z, 6);
  });

  it("keeps the height over the ground", () => {
    const p = play({}, { ...POSE, liftM: 1.3 });
    p.drag(1, [200, 600], [260, 650]);
    expect(p.pose.liftM).toBe(1.3);
    expect(p.edits[0]?.kind).toBe("move");
  });

  it("rests while the phone moves and the finger does not", () => {
    const p = play();
    p.down(1, 200, 600);
    p.move([1, 200, 620]);
    p.move([1, 230, 640]);
    const before = p.shown();
    p.view = phoneView({ x: 0.4, headingDeg: 9, pitchDeg: 30 });
    p.move([1, 230, 640]);
    expect(p.shown().x).toBeCloseTo(before.x, 9);
    expect(p.shown().z).toBeCloseTo(before.z, 9);
  });

  it("does nothing to an item behind the viewer", () => {
    const p = play({}, { ...POSE, z: 5 });
    p.drag(1, [200, 600], [260, 650]);
    expect(p.edits).toEqual([]);
  });

  it("writes nothing when it ends where it began", () => {
    const p = play();
    p.down(1, 200, 600);
    p.move([1, 200, 620]);
    p.move([1, 280, 700]);
    p.move([1, 200, 620]);
    p.up(1);
    expect(p.edits).toEqual([]);
    expect(p.last.pose).toBeNull();
  });
});

describe("a tap", () => {
  it.each([
    ["another item", { part: null, itemId: "pin" }, "pin"],
    ["empty ground", EMPTY, null],
  ])("on %s is told with what it is on", (_, on, itemId) => {
    const p = play();
    p.down(1, 100, 100, on);
    p.move([1, 104, 103]);
    p.up(1, 150);
    expect(p.last.tap).toEqual({ itemId });
    expect(p.edits).toEqual([]);
  });

  it("is none on a part, after a long press, after a way there and back, or with a second finger", () => {
    const part = play();
    part.down(1, 100, 100, { part: "turn", grip: { x: 0, z: -3 } });
    part.up(1, 50);
    const long = play();
    long.down(1, 100, 100);
    long.up(1, 900);
    const back = play();
    back.down(1, 100, 100);
    back.move([1, 140, 100]);
    back.move([1, 100, 100]);
    back.up(1, 100);
    const two = play();
    two.down(1, 100, 100);
    two.down(2, 200, 100);
    two.up(2, 50);
    two.up(1, 50);
    for (const p of [part, long, back, two]) expect(p.taps).toEqual([]);
  });

  it("works with nothing selected, where a drag and two fingers do nothing", () => {
    const p = play();
    p.selected = false;
    p.down(1, 100, 100, { part: null, itemId: "pin" });
    p.up(1, 50);
    expect(p.taps).toEqual([{ itemId: "pin" }]);
    p.drag(1, [100, 100], [200, 200]);
    p.down(1, 100, 100);
    p.down(2, 200, 100);
    p.move([1, 50, 100], [2, 260, 100]);
    p.up(1);
    p.up(2);
    expect(p.edits).toEqual([]);
    expect(p.taps).toHaveLength(1);
  });
});

describe("two fingers", () => {
  const two = (params: Partial<GestureParams> = {}, pose = POSE) => {
    const p = play(params, pose);
    p.down(1, 100, 500);
    p.down(2, 300, 500, EMPTY, 50);
    return p;
  };

  it("size the item from the moment a pinch is told, with no jump", () => {
    const p = two();
    p.move([1, 80, 500], [2, 320, 500]);
    expect(p.last.changing).toBe("size");
    expect(p.shown()).toEqual(POSE);
    p.move([1, 40, 500], [2, 400, 500]);
    expect(p.shown().sizeM).toBeCloseTo(1.5, 9);
    p.up(2);
    expect(p.edits).toEqual([{ kind: "size", sizeM: p.pose.sizeM }]);
  });

  it("keep the size within the item's bounds", () => {
    const p = two();
    p.sizeBounds = { min: 0.5, max: 1.2 };
    p.move([1, 80, 500], [2, 320, 500]);
    p.move([1, 0, 500], [2, 411, 500]);
    expect(p.shown().sizeM).toBe(1.2);
    p.move([1, 190, 500], [2, 230, 500]);
    expect(p.shown().sizeM).toBe(0.5);
  });

  it.each([
    ["half", 15],
    ["full", 30],
  ] as const)(
    "turn it clockwise with the fingers, geared %s",
    (twist, turn) => {
      const p = two({ twist });
      const at = (deg: number) => {
        const dx = 100 * Math.cos((deg * Math.PI) / 180);
        const dy = 100 * Math.sin((deg * Math.PI) / 180);
        p.move([1, 200 - dx, 500 - dy], [2, 200 + dx, 500 + dy]);
      };
      at(12);
      expect(p.last.changing).toBe("turn");
      expect(p.shown()).toEqual(POSE);
      at(42);
      expect(p.shown().headingDeg).toBeCloseTo(turn, 6);
    },
  );

  it("raise it with pan=height, in one line on the screen, and never under the ground", () => {
    const p = two();
    p.move([1, 100, 470], [2, 300, 470]);
    expect(p.last.changing).toBe("lift");
    expect(p.shown()).toEqual(POSE);
    p.move([1, 130, 370], [2, 330, 370]);
    const now = p.shown();
    expect(drawn(now, now.liftM).y).toBeCloseTo(drawn(POSE).y - 100, 6);
    expect([now.x, now.z]).toEqual([POSE.x, POSE.z]);
    p.move([1, 100, 700], [2, 300, 700]);
    expect(p.shown().liftM).toBe(0);
    // It waits on the ground until the fingers are back where it met it.
    p.move([1, 100, 471], [2, 300, 471]);
    expect(p.shown().liftM).toBe(0);
    p.move([1, 100, 460], [2, 300, 460]);
    expect(p.shown().liftM).toBeGreaterThan(0);
  });

  it("move it over the ground with pan=move", () => {
    const p = two({ pan: "move" });
    p.move([1, 100, 470], [2, 300, 470]);
    p.move([1, 150, 450], [2, 350, 450]);
    const now = drawn(p.shown());
    expect(now.x - drawn(POSE).x).toBeCloseTo(50, 6);
    expect(now.y - drawn(POSE).y).toBeCloseTo(-20, 6);
    p.up(1);
    expect(p.edits.map((e) => e.kind)).toEqual(["move"]);
  });

  it("do nothing with pan=none once a shift is told, however they go on", () => {
    const p = two({ pan: "none" });
    p.move([1, 100, 470], [2, 300, 470]);
    p.move([1, 0, 400], [2, 400, 300]);
    p.move([1, 60, 500], [2, 300, 250]);
    expect(p.shown()).toEqual(POSE);
    p.up(1);
    p.up(2);
    expect(p.edits).toEqual([]);
  });

  it("take a move back completely when the second lands within the grace time", () => {
    const p = play();
    p.down(1, 200, 600);
    p.move([1, 200, 620]);
    p.move([1, 240, 660]);
    expect(p.shown()).not.toEqual(POSE);
    p.down(2, 300, 500, EMPTY, 200);
    expect(p.last.pose).toBe(POSE);
    expect(p.edits).toEqual([]);
  });

  it("end the move as its own edit when the second lands later, and go on from there", () => {
    const p = play();
    p.down(1, 200, 600);
    p.move([1, 200, 620]);
    p.move([1, 240, 660]);
    const moved = p.shown();
    p.down(2, 300, 500, EMPTY, 201);
    expect(p.edits).toEqual([{ kind: "move", x: moved.x, z: moved.z }]);
    expect(p.shown()).toEqual(moved);
    p.move([1, 220, 690], [2, 330, 460]);
    p.move([1, 200, 720], [2, 360, 420]);
    p.up(1);
    expect(p.edits.map((e) => e.kind)).toEqual(["move", "size"]);
    expect(p.pose.x).toBe(moved.x);
  });

  it("leave the other finger without effect when one lifts", () => {
    const p = two();
    p.move([1, 80, 500], [2, 320, 500]);
    p.move([1, 60, 500], [2, 340, 500]);
    p.up(2);
    const kept = p.pose;
    p.move([1, 300, 800]);
    expect(p.last.pose).toBeNull();
    // A new finger beside it does nothing either.
    p.down(3, 100, 100);
    p.move([3, 200, 300]);
    p.move([3, 260, 400]);
    p.up(3);
    p.up(1);
    expect(p.pose).toBe(kept);
    expect(p.edits).toHaveLength(1);
  });

  it("are given up when a third lands", () => {
    const p = two();
    p.move([1, 80, 500], [2, 320, 500]);
    p.move([1, 40, 500], [2, 400, 500]);
    p.down(3, 200, 700, EMPTY, 400);
    expect(p.last.pose).toBeNull();
    p.up(1);
    p.up(2);
    p.up(3);
    expect(p.edits).toEqual([]);
    expect(p.pose).toBe(POSE);
  });
});

describe("a part of the controls", () => {
  const KNOB = { x: 0.8, z: -4 };
  const DOT = { x: 0.5, z: -3.5 };
  const at = (spot: { x: number; z: number }) =>
    projectToScreen(VIEW, { ...spot, y: 0 })!;
  /** Holds the part and drags what stands at `from` to where `to` is drawn. */
  function dragPart(
    part: "turn" | "size" | "lift",
    from: { x: number; z: number },
    to: { x: number; y: number },
    pose = POSE,
  ) {
    const p = play({}, pose);
    const a = at(from);
    p.down(1, a.x, a.y, { part, grip: from });
    p.move([1, a.x + 13, a.y]);
    expect(p.shown()).toEqual(pose);
    p.move([1, to.x + 13, to.y]);
    return p;
  }

  it("turns by the way round the item when it is the knob", () => {
    const p = dragPart("turn", KNOB, at({ x: 0, z: -3.2 }));
    expect(p.last.changing).toBe("turn");
    expect(p.shown().headingDeg).toBe(90);
    p.up(1);
    expect(p.edits).toEqual([{ kind: "turn", headingDeg: 90 }]);
  });

  it("sizes by the distance from the middle when it is a dot, whatever the finger does across", () => {
    const out = at({ x: 1, z: -3 });
    expect(dragPart("size", DOT, out).shown().sizeM).toBeCloseTo(2, 2);
    const centre = at({ x: 0, z: -4 });
    const across = { x: -(out.y - centre.y), y: out.x - centre.x };
    const wide = { x: out.x + across.x / 5, y: out.y + across.y / 5 };
    expect(dragPart("size", DOT, wide).shown().sizeM).toBeCloseTo(2, 2);
  });

  it("does not turn a size round when the dot is dragged through the middle", () => {
    const p = dragPart("size", DOT, at({ x: -1, z: -5 }));
    expect(p.shown().sizeM).toBe(0.05);
  });

  it("lifts by the height handle, down to the ground and up to 8 m", () => {
    const lifted = { ...POSE, liftM: 1 };
    const spot = { x: 0, z: -4 };
    const a = at(spot);
    const up = dragPart("lift", spot, { x: a.x, y: a.y - 80 }, lifted);
    expect(drawn(up.shown(), up.shown().liftM).y).toBeCloseTo(
      drawn(lifted, 1).y - 80,
      6,
    );
    expect(
      dragPart("lift", spot, { x: a.x, y: 2000 }, lifted).shown().liftM,
    ).toBe(0);
    expect(
      dragPart("lift", spot, { x: a.x, y: -9000 }, lifted).shown().liftM,
    ).toBe(8);
  });

  it("makes no height of the way to the side when the phone rolls under a resting finger", () => {
    const lifted = { ...POSE, liftM: 1 };
    const spot = { x: 0, z: -4 };
    const a = at(spot);
    const p = dragPart("lift", spot, { x: a.x + 150, y: a.y - 40 }, lifted);
    const { liftM } = p.shown();
    expect(liftM).toBeGreaterThan(1.05);
    p.view = phoneView({ rollDeg: 10 });
    p.move([1, a.x + 163, a.y - 40]);
    expect(p.shown().liftM).toBeCloseTo(liftM, 6);
  });

  it("keeps to its finger: a later one is ignored, on the scene and on another part", () => {
    for (const on of [EMPTY, { part: "size", grip: DOT } as const]) {
      const p = dragPart("turn", KNOB, at({ x: 0, z: -3.2 }));
      p.down(2, 300, 300, on, 500);
      p.move([2, 100, 700]);
      expect(p.shown().headingDeg).toBe(90);
      p.up(2);
      expect(p.last.changing).toBe("turn");
      p.up(1);
      expect(p.edits).toEqual([{ kind: "turn", headingDeg: 90 }]);
    }
  });

  // One finger in ten of a pinch happens to meet a dot or the knob.
  it("lets go for a second finger put down together with one that has not moved yet", () => {
    const p = play();
    const a = at(DOT);
    p.down(1, a.x, a.y, { part: "size", grip: DOT });
    p.move([1, a.x + 5, a.y]);
    p.down(2, a.x - 200, a.y, EMPTY, 120);
    p.move([1, a.x + 5, a.y - 40], [2, a.x - 200, a.y - 40]);
    expect(p.last.changing).toBe("lift");
  });

  it("does not let go once its finger moved, nor after the grace time", () => {
    const moved = play();
    const a = at(KNOB);
    moved.down(1, a.x, a.y, { part: "turn", grip: KNOB });
    moved.move([1, a.x, a.y + 20]);
    moved.down(2, 50, 300, EMPTY, 120);
    expect(moved.last.changing).toBe("turn");
    const late = play();
    late.down(1, a.x, a.y, { part: "turn", grip: KNOB });
    late.down(2, 50, 300, EMPTY, 201);
    late.move([1, a.x, a.y + 20]);
    expect(late.last.changing).toBe("turn");
  });

  it("is no second finger of a move that began long ago, but one of a pinch begun together", () => {
    const knob: TouchTarget = { part: "turn", grip: KNOB };
    const late = play();
    late.down(1, 100, 500);
    late.move([1, 100, 520]);
    late.down(2, 300, 500, knob, 500);
    late.move([2, 390, 500]);
    expect(late.last.changing).toBe("move");
    late.move([1, 120, 520]);
    late.up(1);
    late.up(2);
    expect(late.edits.map((e) => e.kind)).toEqual(["move"]);
    const together = play();
    together.down(1, 100, 500);
    together.down(2, 300, 500, knob, 60);
    together.move([1, 80, 500], [2, 320, 500]);
    expect(together.last.changing).toBe("size");
  });
});

describe("a gesture that is broken off", () => {
  it("restores the start pose bit for bit and writes nothing, by a cancel and by the end of AR", () => {
    const odd = { ...POSE, x: 0.1 + 0.2, z: -4 - 1 / 3 };
    for (const end of ["cancel", "reset"] as const) {
      const p = play({}, odd);
      p.down(1, 200, 600);
      p.move([1, 200, 620]);
      p.move([1, 280, 700]);
      if (end === "cancel") p.cancel(1);
      else p.reset();
      expect(p.last.pose).toBeNull();
      expect(p.pose).toBe(odd);
      p.move([1, 300, 720]);
      p.up(1);
      expect(p.edits).toEqual([]);
    }
  });

  it("does not leave a finger behind that AR's end swallowed", () => {
    const p = play();
    p.down(1, 200, 600);
    p.reset();
    p.drag(7, [200, 600], [260, 650]);
    expect(p.edits.map((e) => e.kind)).toEqual(["move"]);
  });

  it("goes on when only an ignored finger is taken away", () => {
    const p = play();
    p.down(1, 200, 600, { part: "lift", grip: { x: 0, z: -4 } });
    p.move([1, 200, 580]);
    p.down(2, 50, 50, EMPTY, 500);
    p.cancel(2);
    expect(p.last.changing).toBe("lift");
  });
});

describe("an item that hangs in the air", () => {
  // Why: it has to follow the finger where it is drawn, and not where the
  // ground below it is.
  it("moves on its own height", () => {
    const p = play();
    p.groundY = 0.7;
    const start = drawn(p.shown(), 0.7);
    p.down(1, 60, 600);
    p.move([1, 60, 620]);
    p.move([1, 90, 640]);
    expect(drawn(p.shown(), 0.7).x).toBeCloseTo(start.x + 30, 6);
    expect(drawn(p.shown(), 0.7).y).toBeCloseTo(start.y + 20, 6);
  });

  // Why: what counts as the ground may be a sofa, and then all that stands
  // beside it is lower.
  it.each([
    ["two fingers", {}],
    ["two fingers on one that is not seen", { z: 2 }],
  ])("goes below where it was as far as it may: %s", (_, at) => {
    const p = play({ minLiftM: -0.6 }, { ...POSE, ...at });
    p.more = { pushesUnseen: true };
    p.down(1, 100, 300);
    p.down(2, 300, 300, EMPTY, 50);
    p.move([1, 100, 330], [2, 300, 330]);
    p.move([1, 100, 360], [2, 300, 360]);
    expect(p.shown().liftM).toBeLessThan(-0.05);
    expect(p.shown().liftM).toBeGreaterThan(-0.6);
    p.move([1, 100, 900], [2, 300, 900]);
    p.up(1);
    expect(p.pose.liftM).toBe(-0.6);
  });
});

describe("a finger that points nowhere", () => {
  it("says when the finger is where the item cannot go", () => {
    const p = play();
    p.down(1, 206, 600);
    p.move([1, 206, 580]);
    p.move([1, 206, 560]);
    expect(p.last.isOut).toBe(false);
    p.move([1, 206, 40]);
    expect(p.last.isOut).toBe(true);
    p.up(1);
    expect(p.last.isOut).toBe(true);
    expect(p.edits).toHaveLength(1);
  });
});

describe("an item that is seen along its own plane", () => {
  // Why: a figure on a shelf is as high as the phone. There a finger's breadth
  // on the glass is the way across the room, and out of the house.
  it.each([
    ["a little below the eye", 0.2],
    ["as high as the eye", 0],
  ])("goes as far as one before a wall would: %s", (_, belowM) => {
    const p = play();
    p.groundY = VIEW.eye.y - belowM;
    p.more = { pushesUnseen: true };
    p.down(1, 200, 500);
    p.move([1, 200, 480]);
    let before = p.shown();
    for (let y = 470; y >= 380; y -= 10) {
      p.move([1, 200, y]);
      const now = p.shown();
      expect(before.z - now.z).toBeGreaterThan(0.01);
      expect(before.z - now.z).toBeLessThan(0.12);
      before = now;
    }
    p.move([1, 250, 380]);
    expect(p.shown().x).toBeGreaterThan(0.1);
    expect(p.shown().x).toBeLessThan(0.6);
    expect(p.last.isOut).toBe(false);
  });

  // Why: on a high shelf what is nearer is drawn higher. A figure that sinks
  // while the finger goes up cannot be steered.
  it.each([
    ["a little above the eye", 0.3],
    ["well above it", 1.2],
  ])("is drawn higher as the finger goes up: %s", (_, aboveM) => {
    const p = play();
    p.groundY = VIEW.eye.y + aboveM;
    p.more = { pushesUnseen: true };
    p.down(1, 200, 500);
    p.move([1, 200, 480]);
    let before = p.shown();
    // Down again too, over where it begins to be seen flat.
    let y = 480;
    for (const by of [-10, -10, -10, 10, 10, 10, 10, 10, 10, 10, 10]) {
      y += by;
      p.move([1, 200, y]);
      const now = p.shown();
      const rise = drawn(before, p.groundY).y - drawn(now, p.groundY).y;
      expect(Math.sign(rise)).toBe(-Math.sign(by));
      expect(Math.abs(rise)).toBeLessThan(10 + 1e-6);
      before = now;
    }
  });

  // Why: seen well enough it stays under the finger, as everywhere else.
  it.each([
    [0.21, 10],
    [0.19, 3],
  ])(
    "follows the finger down to a fifth of its distance: %f",
    (share, most) => {
      const p = play();
      p.groundY = VIEW.eye.y - share * 4;
      p.more = { pushesUnseen: true };
      p.down(1, 200, 500);
      p.move([1, 200, 480]);
      const before = drawn(p.shown(), p.groundY);
      p.move([1, 200, 490]);
      const went = drawn(p.shown(), p.groundY).y - before.y;
      expect(went).toBeLessThanOrEqual(most + 1e-6);
      expect(went).toBeGreaterThan(most === 10 ? 9.999 : 0.1);
    },
  );

  // Why: a finger is quicker than a frame, and may skip where it gets flat.
  it("does not fly off when the finger leaps to the horizon", () => {
    const p = play();
    p.more = { pushesUnseen: true };
    p.down(1, 206, 600);
    p.move([1, 206, 580]);
    p.move([1, 206, 430]);
    expect(p.shown().z).toBeGreaterThan(-7);
    p.move([1, 206, 40]);
    expect(p.shown().z).toBeGreaterThan(-12);
    expect(p.last.isOut).toBe(false);
  });
});

describe("an item that is not seen", () => {
  // Why: a person who has just acted a figure stands in it. Its feet are
  // behind the phone or far under the screen, and it has to come out by the
  // same gesture as any other.
  it.each([
    ["behind the viewer", { z: 2 }],
    ["right under the phone", { z: 0 }],
    ["half a step ahead", { z: -0.3 }],
  ])("is pushed away and aside when it is %s", (_, at) => {
    const p = play({}, { ...POSE, ...at });
    p.more = { pushesUnseen: true };
    p.down(1, 200, 500);
    p.move([1, 200, 480]);
    expect(p.shown()).toEqual(p.pose);
    p.move([1, 200, 380]);
    const away = p.shown();
    expect(away.z).toBeLessThan(at.z - 0.15);
    expect(away.x).toBeCloseTo(0, 9);
    p.move([1, 300, 380]);
    expect(p.shown().x).toBeGreaterThan(0.03);
    expect(p.shown().z).toBeCloseTo(away.z, 9);
    p.up(1);
    expect(p.edits).toHaveLength(1);
    expect(p.last.isOut).toBe(false);
  });

  it("goes with the finger as soon as it is seen, without a jump", () => {
    const p = play({}, { ...POSE, z: 0.3 });
    p.more = { pushesUnseen: true };
    p.down(1, 200, 700);
    p.move([1, 200, 680]);
    let before = p.shown();
    for (let y = 676; y > 100; y -= 4) {
      p.move([1, 200, y]);
      const now = p.shown();
      expect(now.z).toBeLessThanOrEqual(before.z);
      expect(before.z - now.z).toBeLessThan(0.2);
      before = now;
    }
    const spot = drawn(before);
    p.move([1, 230, 104]);
    expect(drawn(p.shown()).x).toBeCloseTo(spot.x + 30, 6);
  });

  it("is lifted, too", () => {
    const p = play({}, { ...POSE, z: 2 });
    p.more = { pushesUnseen: true };
    p.down(1, 100, 500);
    p.down(2, 300, 500, EMPTY, 50);
    p.move([1, 100, 470], [2, 300, 470]);
    p.move([1, 100, 370], [2, 300, 370]);
    expect(p.shown().liftM).toBeGreaterThan(0.2);
    p.move([1, 100, 900], [2, 300, 900]);
    expect(p.shown().liftM).toBe(0);
  });

  it("is not pushed farther away than any other goes", () => {
    const p = play({ maxDistanceM: 5 }, { ...POSE, z: 4 });
    p.more = { pushesUnseen: true };
    p.down(1, 200, 100);
    p.move([1, 200, 120]);
    for (let y = 124; y < 900; y += 4) p.move([1, 200, y]);
    expect(p.shown().z).toBeLessThanOrEqual(5);
    expect(p.shown().z).toBeGreaterThan(4.8);
    expect(p.last.isOut).toBe(true);
    // A finger that rests is told in every frame.
    p.move([1, 200, 896]);
    expect(p.last.isOut).toBe(true);
  });
});

describe("the ground under an item that can be pushed into it", () => {
  const CATCH = DEFAULT_GESTURE_PARAMS.catchPx;
  const spot = { x: POSE.x, z: POSE.z };
  /** What changes a height, each with a finger that is `y` px down. */
  const HANDS = {
    "the height handle": (p: ReturnType<typeof play>) => {
      p.down(1, 200, 400, { part: "lift", grip: spot });
      p.move([1, 213, 400]);
      return (y: number) => p.move([1, 213, 400 + y]);
    },
    "two fingers": (p: ReturnType<typeof play>) => {
      p.down(1, 100, 400);
      p.down(2, 300, 400, EMPTY, 50);
      p.move([1, 100, 370], [2, 300, 370]);
      return (y: number) => p.move([1, 100, 370 + y], [2, 300, 370 + y]);
    },
  };
  const sinking = (liftM: number, z = POSE.z) => {
    const p = play({}, { ...POSE, liftM, z });
    p.minLiftM = -0.9;
    return p;
  };

  // Why: an item let down onto the ground must not end up in it because the
  // finger went a little far, and one that is meant to must not need a second
  // gesture.
  it.each(Object.entries(HANDS))(
    "catches it on the way down, then lets it in: %s",
    (_, hand) => {
      const p = sinking(0);
      const to = hand(p);
      to(CATCH - 1);
      expect(p.shown().liftM).toBe(0);
      to(CATCH + 40);
      const now = p.shown();
      expect(drawn(now, now.liftM).y).toBeCloseTo(drawn(POSE).y + 40, 6);
      p.up(1);
      expect(p.edits).toEqual([{ kind: "lift", liftM: now.liftM }]);
    },
  );

  it.each(Object.entries(HANDS))(
    "catches it on the way up, then lets it go: %s",
    (_, hand) => {
      const p = sinking(-0.2);
      const way = drawn(POSE, -0.2).y - drawn(POSE).y;
      const to = hand(p);
      to(-way - 1);
      expect(p.shown().liftM).toBe(0);
      to(-way - CATCH + 1);
      expect(p.shown().liftM).toBe(0);
      to(-way - CATCH - 30);
      const now = p.shown();
      expect(drawn(now, now.liftM).y).toBeCloseTo(drawn(POSE).y - 30, 6);
    },
  );

  it("rises from the ground at once: only the way down is caught there", () => {
    const p = sinking(0);
    HANDS["the height handle"](p)(-10);
    expect(p.shown().liftM).toBeGreaterThan(0.01);
  });

  it("stops where only what must stay to be grabbed is over the ground", () => {
    const p = sinking(0);
    HANDS["the height handle"](p)(480);
    expect(p.shown().liftM).toBe(-0.9);
  });

  // Why: a size typed in the sheet, or an older file, may leave an item deeper
  // than a finger would. Touched, it must not jump out.
  it("leaves one that is deeper already where it is", () => {
    const p = sinking(-1.4);
    HANDS["the height handle"](p)(30);
    expect(p.shown().liftM).toBe(-1.4);
  });

  it("catches one that is not seen as well", () => {
    const p = sinking(0, 2);
    p.more = { pushesUnseen: true };
    const to = HANDS["two fingers"](p);
    to(CATCH - 1);
    expect(p.shown().liftM).toBe(0);
    to(CATCH + 40);
    expect(p.shown().liftM).toBeLessThan(-0.02);
    // A pixel is worth a little less there than where it came from.
    to(0);
    expect(Math.abs(p.shown().liftM)).toBeLessThan(0.01);
    to(-40);
    expect(p.shown().liftM).toBeGreaterThan(0.02);
  });
});

it("has a farthest distance the ground search keeps to", () => {
  // The one number the two files share: a change in one must reach the other.
  const p = play({ maxDistanceM: 5 });
  p.down(1, 206, 600);
  p.move([1, 206, 580]);
  for (let y = 578; y > 300; y -= 2) p.move([1, 206, y]);
  const now = p.shown();
  expect(-now.z).toBeLessThanOrEqual(5);
  expect(-now.z).toBeGreaterThan(4.9);
  expect(groundUnder(VIEW, drawn(now), 0, 5)).not.toBeNull();
});
