/**
 * Why these tests matter: fingers come in every order. The rules that protect
 * a tour (one edit per gesture, none after a cancel, no jump) must hold for
 * sequences nobody thought of, not only for the ones in the examples.
 */
import fc from "fast-check";
import { uniformIn } from "gps-plus-slam-app-framework/test-utils/uniform-arbitrary";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_GESTURE_PARAMS,
  type ArItemPose,
  type GestureEvent,
  type TouchTarget,
} from "./ar-gesture.js";
import { gesturePlayer } from "./ar-gesture-player.js";
import { phoneView } from "./ar-test-view.js";

const VIEW = phoneView();
const POSE: ArItemPose = {
  x: 0.3,
  z: -4.1,
  liftM: 0.7,
  headingDeg: 33,
  sizeM: 1.1,
};

const x = uniformIn(0, 412);
const y = uniformIn(0, 915);
const id = fc.integer({ min: 1, max: 4 });
const scene: TouchTarget = { part: null, itemId: null };
const target: fc.Arbitrary<TouchTarget> = fc.oneof(
  { weight: 3, arbitrary: fc.constant(scene) },
  fc.record({
    part: fc.constantFrom("turn" as const, "size" as const, "lift" as const),
    grip: fc.record({ x: uniformIn(0.5, 1), z: uniformIn(-4.8, -3.4) }),
  }),
);
const event: fc.Arbitrary<GestureEvent> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("down" as const),
      touch: fc.record({ id, x, y }),
      on: target,
      timeMs: fc.constant(0),
    }),
  },
  {
    weight: 8,
    arbitrary: fc.record({
      kind: fc.constant("move" as const),
      touches: fc.uniqueArray(fc.record({ id, x, y }), {
        minLength: 1,
        maxLength: 3,
        selector: (t) => t.id,
      }),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("up" as const),
      id,
      timeMs: fc.constant(0),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("cancel" as const), id }),
  },
);
/** The events, `gapMs` apart. */
const sequence = fc
  .tuple(
    fc.array(fc.tuple(event, fc.integer({ min: 0, max: 250 })), {
      minLength: 5,
      maxLength: 60,
    }),
  )
  .map(([list]) => {
    let timeMs = 0;
    return list.map(([e, gap]): GestureEvent => {
      timeMs += gap;
      return "timeMs" in e ? { ...e, timeMs } : e;
    });
  });
const pan = fc.constantFrom(
  "height" as const,
  "move" as const,
  "none" as const,
);
const twist = fc.constantFrom(
  "half" as const,
  "soft" as const,
  "full" as const,
);
const player = (over: Partial<typeof DEFAULT_GESTURE_PARAMS> = {}) =>
  gesturePlayer({
    view: VIEW,
    pose: POSE,
    params: { ...DEFAULT_GESTURE_PARAMS, ...over },
  });

const FIELDS = {
  move: ["x", "z"],
  turn: ["headingDeg"],
  size: ["sizeM"],
  lift: ["liftM"],
};

describe("over any sequence of fingers", () => {
  it("writes at most one edit per gesture, of one kind, and exactly what was shown", () => {
    fc.assert(
      fc.property(sequence, pan, twist, (events, panDoes, gear) => {
        const p = player({ pan: panDoes, twist: gear });
        let edits = 0;
        /** What was written against the rules. */
        const wrong: unknown[] = [];
        for (const e of events) {
          if (p.last.state.now.phase === "idle") edits = 0;
          const shown = p.shown();
          const stored = p.pose;
          const { edit, state } = p.send(e);
          if (edit === null) {
            if (p.pose !== stored) wrong.push(["changed without an edit", e]);
            continue;
          }
          edits += 1;
          // The second finger that came late ends one gesture and begins
          // the next; nothing else may write without lifting.
          const next = e.kind === "down" && state.now.phase === "two";
          if (!next && e.kind !== "up") wrong.push(["written by", e]);
          if (edits > 1) wrong.push(["a second edit", edit]);
          if (next) edits = 0;
          const { kind: _, ...values } = edit;
          if (Object.keys(values).join() !== FIELDS[edit.kind].join()) {
            wrong.push(["more than one kind", edit]);
          }
          if (JSON.stringify(p.pose) !== JSON.stringify(shown)) {
            wrong.push(["not what was shown", edit, shown]);
          }
        }
        expect(wrong).toEqual([]);
      }),
      { numRuns: 400 },
    );
  });

  it("restores the stored pose on a cancel and writes nothing until all fingers are up", () => {
    fc.assert(
      fc.property(sequence, sequence, (events, rest) => {
        const p = player();
        for (const e of events) p.send(e);
        fc.pre(p.last.state.ids.length > 0);
        const { now, ids } = p.last.state;
        const held = now.phase === "one" ? now.finger.id : ids[0]!;
        const stored = p.pose;
        p.cancel(held);
        expect(p.last.pose).toBeNull();
        for (const e of rest) {
          if (p.last.state.now.phase === "idle") break;
          p.send(e);
          expect(p.pose).toBe(stored);
          expect(p.last.pose).toBeNull();
        }
      }),
      { numRuns: 400 },
    );
  });

  it("never lifts an item under the ground, past its bounds or off the 30 m", () => {
    fc.assert(
      fc.property(sequence, pan, (events, panDoes) => {
        const p = player({ pan: panDoes });
        for (const e of events) {
          p.send(e);
          const { liftM, sizeM, x: px, z, headingDeg } = p.shown();
          expect(liftM).toBeGreaterThanOrEqual(0);
          expect(liftM).toBeLessThanOrEqual(8);
          expect(sizeM).toBeGreaterThanOrEqual(0.05);
          expect(sizeM).toBeLessThanOrEqual(50);
          expect(Math.hypot(px, z)).toBeLessThanOrEqual(30 + 1e-9);
          expect(headingDeg >= 0 && headingDeg < 360).toBe(true);
        }
      }),
      { numRuns: 400 },
    );
  });
});

/** Two fingers round a middle, span and angle as given. */
const fingers = (cx: number, cy: number, span: number, deg: number) => {
  const dx = (span / 2) * Math.cos((deg * Math.PI) / 180);
  const dy = (span / 2) * Math.sin((deg * Math.PI) / 180);
  return [
    [1, cx - dx, cy - dy],
    [2, cx + dx, cy + dy],
  ] as const;
};

describe("what two fingers do on the side", () => {
  it("a parallel shift with up to 5 % of distance and 5 degrees of twist changes neither size nor heading", () => {
    fc.assert(
      fc.property(
        uniformIn(80, 300),
        uniformIn(0, 180),
        uniformIn(-0.05, 0.05),
        uniformIn(-5, 5),
        uniformIn(0, 360),
        uniformIn(40, 250),
        pan,
        (span, deg, share, turn, way, length, panDoes) => {
          const p = player({ pan: panDoes });
          const [a, b] = fingers(206, 450, span, deg);
          p.down(...a);
          p.down(...b, scene, 40);
          for (let k = 1; k <= 40; k++) {
            const t = k / 40;
            const dir = (way * Math.PI) / 180;
            p.move(
              ...fingers(
                206 + Math.cos(dir) * length * t,
                450 + Math.sin(dir) * length * t,
                span * (1 + share * t),
                deg + turn * t,
              ),
            );
          }
          expect(p.shown().sizeM).toBe(POSE.sizeM);
          expect(p.shown().headingDeg).toBe(POSE.headingDeg);
        },
      ),
    );
  });

  it("a pinch with a drifting middle changes neither place nor height", () => {
    fc.assert(
      fc.property(
        uniformIn(100, 200),
        uniformIn(0, 180),
        uniformIn(1.4, 2.2),
        fc.boolean(),
        uniformIn(-40, 40),
        uniformIn(-40, 40),
        fc.constantFrom("height" as const, "move" as const),
        (span, deg, ratio, closing, dx, dy, panDoes) => {
          const p = player({ pan: panDoes });
          const [a, b] = fingers(206, 450, span, deg);
          p.down(...a);
          p.down(...b, scene, 40);
          const to = closing ? 1 / ratio : ratio;
          for (let k = 1; k <= 60; k++) {
            const t = k / 60;
            p.move(
              ...fingers(
                206 + dx * t,
                450 + dy * t,
                span * (1 + (to - 1) * t),
                deg,
              ),
            );
          }
          const { x: px, z, liftM, headingDeg, sizeM } = p.shown();
          expect([px, z, liftM, headingDeg]).toEqual([
            POSE.x,
            POSE.z,
            POSE.liftM,
            POSE.headingDeg,
          ]);
          expect(sizeM).not.toBe(POSE.sizeM);
        },
      ),
    );
  });
});

describe("no jump", () => {
  it("at the lock, at the second finger and when a finger lifts, for small steps", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.constantFrom(1, 2), uniformIn(-4, 4), uniformIn(-4, 4)),
          { minLength: 20, maxLength: 120 },
        ),
        fc.integer({ min: 0, max: 100 }),
        pan,
        twist,
        (moves, secondAt, panDoes, gear) => {
          const p = player({ pan: panDoes, twist: gear });
          const at = { 1: { x: 120, y: 600 }, 2: { x: 300, y: 560 } };
          p.down(1, at[1].x, at[1].y);
          let shown = p.shown();
          const near = () => {
            const now = p.shown();
            // 4 px at this place are at most 10 cm of ground.
            expect(Math.hypot(now.x - shown.x, now.z - shown.z)).toBeLessThan(
              0.1,
            );
            expect(Math.abs(now.liftM - shown.liftM)).toBeLessThan(0.1);
            expect(Math.abs(now.sizeM / shown.sizeM - 1)).toBeLessThan(0.05);
            const turn = Math.abs(now.headingDeg - shown.headingDeg);
            expect(Math.min(turn, 360 - turn)).toBeLessThan(4);
            shown = now;
          };
          moves.forEach(([finger, dx, dy], i) => {
            if (i === secondAt) {
              p.down(2, at[2].x, at[2].y, scene, 5000);
              near();
            }
            const f = at[finger];
            f.x += dx;
            f.y += dy;
            p.move([finger, f.x, f.y]);
            near();
          });
          p.up(1);
          near();
          p.up(2);
          near();
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("who holds what", () => {
  it("a finger that starts on a part changes that alone, one that starts off it never does", () => {
    fc.assert(
      fc.property(
        target,
        fc.array(fc.tuple(x, y), { minLength: 1, maxLength: 20 }),
        (on, way) => {
          const p = player();
          p.down(1, 206, 500, on);
          for (const [px, py] of way) p.move([1, px, py]);
          p.up(1);
          const kinds = p.edits.map((e) => e.kind);
          const allowed = on.part ?? "move";
          expect(kinds.every((k) => k === allowed)).toBe(true);
        },
      ),
    );
  });
});

// Why: the ground's catch is a way that the finger goes and the item does not.
// Were it counted by the steps in which a finger is told, a slow hand would
// find the item elsewhere than a quick one, and going back would not undo.
describe("an item at the ground, over any way of a finger", () => {
  const starts = uniformIn(-0.85, 0.8);
  const ways = fc.array(uniformIn(-300, 380), { minLength: 1, maxLength: 12 });
  const lifted = (
    startM: number,
    ys: readonly number[],
    more: { readonly pushesUnseen?: boolean; readonly z?: number } = {},
  ) => {
    const p = gesturePlayer({
      view: VIEW,
      pose: { ...POSE, z: more.z ?? POSE.z, liftM: startM },
      params: DEFAULT_GESTURE_PARAMS,
    });
    p.more = { pushesUnseen: more.pushesUnseen ?? false };
    p.minLiftM = -0.9;
    p.down(1, 200, 500, { part: "lift", grip: { x: POSE.x, z: POSE.z } });
    p.move([1, 213, 500]);
    for (const dy of ys) p.move([1, 213, 500 + dy]);
    return p.shown().liftM;
  };

  it("stands by where the finger is, not by the way it took", () => {
    fc.assert(
      fc.property(starts, ways, (startM, ys) => {
        expect(lifted(startM, ys)).toBeCloseTo(lifted(startM, [ys.at(-1)!]), 6);
        expect(lifted(startM, [...ys, 0])).toBeCloseTo(startM, 6);
      }),
    );
  });

  it("goes down with the finger, never up, and never too deep", () => {
    fc.assert(
      fc.property(starts, ways, (startM, ys) => {
        const down = [...ys]
          .sort((a, b) => a - b)
          .map((y) => lifted(startM, [y]));
        expect(Math.min(...down)).toBeGreaterThanOrEqual(-0.9);
        const risen = down.map((liftM, i) => liftM - (down[i - 1] ?? liftM));
        expect(Math.max(...risen)).toBeLessThanOrEqual(1e-9);
      }),
    );
  });
});
