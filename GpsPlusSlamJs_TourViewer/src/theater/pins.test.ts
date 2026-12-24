/**
 * Why these tests matter: a pin is the creator's hand on the figure. It has
 * to stand where it was put, and what was acted has to stay: a figure that
 * slides, or walks through the air, shows that nobody acted this.
 */
import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import type { Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import {
  correctTake,
  HEIGHT_M,
  heldNear,
  isActedAtBase,
  JUMP_S,
  RADIUS_M,
  type Held,
} from "./pins";
import { turnsOf } from "./quiet-stretches";

type Recorded = (t: number) => PlacedFigure;
const pinAt = (atS: number, more: Partial<Pin> = {}): Pin => ({
  atS,
  shift: [0, 0, 0],
  turn: 0,
  size: 1,
  nod: 0,
  roll: 0,
  lookAt: null,
  ...more,
});
const figureAt = (x: number, z: number, yaw = 0, pitch = 0): PlacedFigure => {
  const q = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, "YXZ"));
  return {
    feet: [x, 0, z],
    head: { position: [0, 0.2, 0], rotation: [q.x, q.y, q.z, q.w] },
  };
};
/** Stands, and sways as a person does. */
const stands: Recorded = (t) =>
  figureAt(0.02 * Math.sin(2 * t), 0.02 * Math.cos(1.3 * t));
/** Walks a metre a second along -z, where it looks. */
const walks: Recorded = (t) => figureAt(0, -t);
const nobody = () => null;
const TAKE = "take";
const pinnedTake = (recorded: Recorded, ...pins: Pin[]) =>
  correctTake(recorded, { takeId: TAKE, pins, base: null })!;
/** The take with these pins. */
function pinned(recorded: Recorded, ...pins: Pin[]) {
  const corrected = pinnedTake(recorded, ...pins);
  return (t: number, feetOf: Parameters<typeof corrected>[1] = nobody) =>
    corrected(t, feetOf);
}
const heights = (at: (t: number) => PlacedFigure, from: number, to: number) =>
  Array.from(
    { length: 201 },
    (_, i) => at(from + ((to - from) * i) / 200).feet[1],
  );
const yawOf = (figure: PlacedFigure): number =>
  turnsOf(figure.head.rotation).yaw;

describe("a take", () => {
  it("plays as it was recorded where nothing is pinned", () => {
    const none = { takeId: TAKE, pins: [], base: null };
    expect(correctTake(walks, none)).toBeNull();
  });

  it("is moved whole by its only pin, its walk with it", () => {
    const at = pinned(walks, pinAt(2, { shift: [1, 0, 3] }));
    expect(at(0).feet).toEqual([1, 0, 3]);
    expect(at(5).feet).toEqual([1, 0, -2]);
    expect(at(2).head.position).toEqual(walks(2).head.position);
  });

  it("still walks forward after it was turned", () => {
    // Why this test matters: a figure turned to the side alone would walk
    // like a crab.
    const at = pinned(walks, pinAt(2, { turn: Math.PI / 2 }));
    expect(at(2).feet[0]).toBeCloseTo(0, 9);
    expect(at(2).feet[2]).toBeCloseTo(-2, 9);
    // Turned to its left it walks along -x, and looks there.
    expect(at(3).feet[0]).toBeCloseTo(-1, 9);
    expect(at(3).feet[2]).toBeCloseTo(-2, 9);
    expect(yawOf(at(3))).toBeCloseTo(Math.PI / 2, 9);
  });

  it("keeps its nods on top of a head that is held otherwise", () => {
    const nods: Recorded = (t) => figureAt(0, 0, 0, 0.2 * Math.sin(t));
    const at = pinned(nods, pinAt(0, { nod: 0.3, roll: 0.1, size: 2 }));
    expect(turnsOf(at(1).head.rotation).pitch).toBeCloseTo(
      0.3 + 0.2 * Math.sin(1),
      9,
    );
    expect(turnsOf(at(0).head.rotation).roll).toBeCloseTo(0.1, 9);
    expect(at(1).size).toBe(2);
    expect(at(1).feet).toEqual([0, 0, 0]);
  });

  it("is never below the floor", () => {
    const at = pinned(stands, pinAt(1, { shift: [0, -0.4, 0] }));
    expect(at(1).feet[1]).toBe(0);
    // One that was acted on a step below the stage stays there.
    const low: Recorded = (t) => ({ ...stands(t), feet: [0, -0.3, 0] });
    expect(pinned(low, pinAt(1))(1).feet[1]).toBe(-0.3);
    const lower = pinned(low, pinAt(1, { shift: [0, -0.4, 0] }));
    expect(lower(1).feet[1]).toBe(-0.3);
  });
});

describe("a take that goes on from another", () => {
  // Why these tests matter: it must begin where that one was put, and not
  // where it was recorded.
  /** The take from its second `cutS` on, as a recording of its own. */
  const from =
    (recorded: Recorded, cutS: number): Recorded =>
    (t) =>
      recorded(cutS + t);
  const goneOn = (recorded: Recorded, start: Held | null, ...pins: Pin[]) => {
    const pinning = { takeId: "on", pins, base: null, start };
    return correctTake(recorded, pinning);
  };
  const near = (a: PlacedFigure, b: PlacedFigure) => {
    a.feet.forEach((v, i) => expect(v).toBeCloseTo(b.feet[i]!, 9));
    expect(yawOf(a)).toBeCloseTo(yawOf(b), 9);
    expect(a.size).toBeCloseTo(b.size!, 9);
  };
  const HERE = pinAt(1, { shift: [1, 0, 0] });

  it("goes on with the pin that holds there", () => {
    const sofa = pinAt(1, { shift: [1, 0.4, 0], turn: 1, size: 2 });
    const older = correctTake(walks, {
      ...{ takeId: TAKE, base: null },
      pins: [sofa, pinAt(9, { shift: [5, 0, 5] })],
    })!;
    const on = goneOn(from(walks, 4), older.heldAt(4))!;
    // Also later than the next pin of that one, which is behind the cut.
    for (const t of [0, 0.5, 2]) near(on(t, nobody), older(4 + t, nobody));
    expect(on(6, nobody).feet[1]).toBeCloseTo(0.4, 9);
  });

  it("goes on with what is reached on a walked way", () => {
    const to = pinAt(9, { shift: [3, 0, 0], turn: 0.05, size: 2 });
    const older = pinnedTake(walks, HERE, to);
    const on = goneOn(from(walks, 5), older.heldAt(5))!;
    near(on(0, nobody), older(5, nobody));
    const [x] = on(0, nobody).feet;
    expect(x).toBeGreaterThan(1.5);
    expect(x).toBeLessThan(2.5);
  });

  it("goes on with where a jump under way leads", () => {
    const older = pinnedTake(stands, HERE, pinAt(5, { shift: [3, 0, 0] }));
    const on = goneOn(from(stands, 4.8), older.heldAt(4.8))!;
    expect(on(0, nobody).feet[0]).toBeCloseTo(3 + stands(4.8).feet[0], 9);
    expect(goneOn(stands, older.heldAt(4.3))!(0, nobody).feet[0]).toBeCloseTo(
      1 + stands(0).feet[0],
      9,
    );
  });

  it("goes over to its own first pin from there", () => {
    const own = pinAt(3, { shift: [5, 0, 0] });
    const pinnedOne = pinnedTake(stands, HERE);
    for (const [start, x] of [
      [pinnedOne.heldAt(2), 1],
      [null, 0],
    ] as const) {
      const on = goneOn(stands, start, own)!;
      for (const t of [-5, 0, 2.3])
        expect(on(t, nobody).feet[0]).toBeCloseTo(x + stands(t).feet[0], 9);
      expect(on(3, nobody).feet[0]).toBeCloseTo(5 + stands(3).feet[0], 9);
    }
    // And along with its steps, also seen before it begins.
    const on = goneOn(walks, pinnedOne.heldAt(2), pinAt(9, own))!;
    expect(on(-1, nobody).feet[0]).toBeCloseTo(1, 9);
    expect(on(4, nobody).feet[0]).toBeGreaterThan(1.5);
  });

  it("begins at its own pin when that is at its start", () => {
    const start = pinnedTake(stands, HERE).heldAt(2);
    const on = goneOn(stands, start, pinAt(0, { shift: [5, 0, 0] }))!;
    expect(on(0, nobody).feet[0]).toBe(5 + stands(0).feet[0]);
  });

  it("plays as it was recorded where nothing is pinned", () => {
    expect(goneOn(walks, null)).toBeNull();
  });

  it("follows the base only through that one, or when it was set in it", () => {
    const base = {
      ...pinAt(2, { shift: [0, 0.4, 0] }),
      takeId: "another",
      around: [0, 0, 0] as const,
    };
    const pinning = { takeId: "on", pins: [], base, start: null };
    expect(correctTake(walks, pinning)).toBeNull();
    const own = { ...pinning, base: { ...base, takeId: "on" } };
    expect(correctTake(walks, own)!(2, nobody).feet[1]).toBeCloseTo(0.4, 9);
  });
});

it("tells a take that was acted where the base has put the figure", () => {
  // Why this test matters: a squirrel acted over the real sofa would float at
  // double height, and one acted from the floor would stay beside it.
  const base = {
    ...pinAt(2, { shift: [1, 0.4, 0] }),
    takeId: "another",
    around: [0, 0, 0] as const,
  };
  expect(isActedAtBase(base, [1, 0.4, 0.2])).toBe(true);
  expect(isActedAtBase(base, [0.1, 0, 0.2])).toBe(false);
  // Halfway it is not nearer.
  expect(isActedAtBase({ ...base, shift: [2, 0, 0] }, [1, 0, 3])).toBe(false);
  // Only the height tells these two apart.
  const up = { ...base, shift: [0, 0.4, 0] as const };
  expect(isActedAtBase(up, [0.3, 0.38, 0])).toBe(true);
  expect(isActedAtBase(up, [0.3, 0, 0])).toBe(false);
  // Nothing is put below the floor.
  const down = { ...base, shift: [0, -5, 1] as const };
  expect(isActedAtBase(down, [0, 0, 0.9])).toBe(true);
});

describe("the base of an actor", () => {
  const base = {
    ...pinAt(2, { shift: [0, 0.4, 0], lookAt: "king" }),
    takeId: TAKE,
    around: [0, 0, -2] as const,
  };
  it("is one of the pins of the take it was set in", () => {
    const at = correctTake(stands, {
      takeId: TAKE,
      pins: [pinAt(4)],
      base,
    })!;
    expect(at(2, nobody).feet[1]).toBeCloseTo(0.4, 9);
    expect(at(4, nobody).feet).toEqual(stands(4).feet);
  });

  it("puts every other take of the actor, also one made later", () => {
    // Why this test matters: the squirrel sits on the sofa after one grip. A
    // second take must find it there.
    const other = correctTake(walks, { takeId: "later", pins: [], base })!;
    expect(other(2, nobody).feet).toEqual([0, 0.4, -2]);
    // It looks at the king all the time: no moment of this take began that.
    const king = { feet: [5, 0, -2] as const, sinceS: 99 };
    expect(yawOf(other(2, (id) => (id === "king" ? king : null)))).toBeCloseTo(
      -Math.PI / 2,
      2,
    );
  });

  it("does not move a take that has pins of its own", () => {
    const pins = [pinAt(1)];
    const other = correctTake(walks, { takeId: "later", pins, base })!;
    expect(other(3, nobody).feet).toEqual(walks(3).feet);
  });
});

describe("between two pins the figure", () => {
  it("goes over with its own steps where it walks", () => {
    const at = pinned(walks, pinAt(1), pinAt(7, { shift: [1, 0, 0] }));
    expect(Math.max(...heights(at, 1, 7))).toBe(0);
    expect(at(1).feet).toEqual([0, 0, -1]);
    expect(at(7).feet).toEqual([1, 0, -7]);
    expect(at(4).feet[0]).toBeGreaterThan(0.4);
    expect(at(4).feet[0]).toBeLessThan(0.6);
  });

  it("stands still while it does so", () => {
    /** Walks, stands from 3 to 6, walks on. */
    const halts: Recorded = (t) =>
      figureAt(0, -(t < 3 ? t : t < 6 ? 3 : t - 3));
    const at = pinned(halts, pinAt(0), pinAt(9, { shift: [1, 0, 0] }));
    expect(at(5.8).feet).toEqual(at(3.2).feet);
    expect(at(9).feet).toEqual([1, 0, -6]);
  });

  it.each([
    ["stands", stands],
    ["goes a few centimetres", (t: number) => figureAt(0, -0.01 * t)],
  ])("jumps shortly before the second one where it %s", (_, recorded) => {
    // Why this test matters: a figure that slides over the floor is no
    // figure any more.
    const at = pinned(recorded, pinAt(1), pinAt(7, { shift: [1, 0, 0] }));
    const before = 7 - JUMP_S - 0.01;
    recorded(before).feet.forEach((v, i) =>
      expect(at(before).feet[i]).toBeCloseTo(v, 9),
    );
    const up = heights(at, 7 - JUMP_S, 7);
    expect(Math.max(...up)).toBeCloseTo(0.1, 3);
    expect(at(7).feet[0]).toBeCloseTo(1 + recorded(7).feet[0], 9);
    expect(at(7).feet[1]).toBeCloseTo(0, 9);
  });

  it("jumps too where a pin only turns it while it walks", () => {
    // Why this test matters: about the pin's own place a turn changes
    // nothing. Just before, the turned way is far beside the other one, and
    // the figure would slide over to it.
    const at = pinned(walks, pinAt(1), pinAt(4, { turn: Math.PI / 2 }));
    const lands = 4 - JUMP_S;
    expect(at(lands).feet[0]).toBeCloseTo(0, 9);
    expect(Math.max(...heights(at, lands, 4))).toBeGreaterThan(0.05);
    expect(at(4).feet[1]).toBeCloseTo(0, 9);
    expect(at(4).feet[2]).toBeCloseTo(-4, 9);
  });

  it("jumps where the way is short for the change", () => {
    const at = pinned(walks, pinAt(1), pinAt(3, { shift: [1.5, 0, 0] }));
    expect(Math.max(...heights(at, 1, 3))).toBeGreaterThan(0.05);
  });

  it.each([
    ["from the floor to a table", 0, 0.7],
    ["from a table to the floor", 0.7, 0],
    ["from a sofa to a chair of the same height", 0.45, 0.45],
  ])("jumps %s, though it walks", (_, from, to) => {
    // Why this test matters: spread over the walk it would go through the
    // air between the two.
    const at = pinned(
      walks,
      pinAt(1, { shift: [0, from, 0] }),
      pinAt(7, { shift: [0.4, to, 0] }),
    );
    expect(at(7 - JUMP_S - 0.01).feet[1]).toBeCloseTo(from, 9);
    const top = Math.max(...heights(at, 7 - JUMP_S, 7));
    expect(top).toBeGreaterThan(Math.max(from, to) + 0.09);
    expect(top).toBeLessThan(Math.max(from, to) + 0.11);
    expect(at(7).feet[1]).toBeCloseTo(to, 9);
    expect(at(8).feet[1]).toBeCloseTo(to, 9);
  });

  it("does not jump between two places near each other on one table", () => {
    const at = pinned(
      stands,
      pinAt(1, { shift: [0, 0.7, 0] }),
      pinAt(5, { shift: [0.05, 0.7, 0] }),
    );
    for (const y of heights(at, 0, 6)) expect(y).toBeCloseTo(0.7, 9);
    expect(at(5).feet[0]).toBeCloseTo(0.05 + stands(5).feet[0], 9);
  });

  it("does not jump where only its size and its head change", () => {
    const at = pinned(stands, pinAt(1), pinAt(5, { size: 4, nod: 0.5 }));
    expect(Math.max(...heights(at, 1, 5))).toBe(0);
    expect(at(5 - JUMP_S / 2).size).toBeCloseTo(2, 9);
    expect(at(1).size).toBe(1);
  });

  it("needs no second jump where one was acted", () => {
    // Why this test matters: the corrections are compared, not the places.
    const hops: Recorded = (t) => ({
      ...figureAt(t < 3 ? 0 : 1, 0),
      feet: [t < 3 ? 0 : 1, t < 3 ? 0 : 0.5, 0],
    });
    const same = { shift: [0.3, 0.02, 0] as const };
    const at = pinned(hops, pinAt(1, same), pinAt(5, same));
    expect(at(4.8).feet[1]).toBeCloseTo(0.52, 9);
    expect(at(2.9).feet[1]).toBeCloseTo(0.02, 9);
  });

  it("jumps as long as there is time", () => {
    const at = pinned(stands, pinAt(1), pinAt(1.2, { shift: [0, 0.5, 0] }));
    expect(at(1).feet[1]).toBeCloseTo(0, 9);
    expect(at(1.2).feet[1]).toBeCloseTo(0.5, 9);
  });
});

describe("on furniture", () => {
  it("the figure does not walk off through the air", () => {
    const at = pinned(walks, pinAt(1, { shift: [0, HEIGHT_M + 0.01, 0] }));
    expect(at(1).feet[2]).toBeCloseTo(-1, 9);
    expect(at(9).feet[2]).toBeGreaterThanOrEqual(-1 - RADIUS_M);
    // Near the pin its steps are as long as they were acted.
    expect(at(1.02).feet[2]).toBeCloseTo(-1.02, 4);
  });

  it("a way that was acted up there is not held back", () => {
    const high: Recorded = (t) => ({ ...walks(t), feet: [0, 0.7, -t] });
    const at = pinned(high, pinAt(1, { shift: [0, HEIGHT_M - 0.01, 0] }));
    expect(at(4).feet[2]).toBeCloseTo(-4, 9);
  });

  it("the middle is left as it is", () => {
    expect(heldNear([0, 0], 0.25)).toEqual([0, 0]);
  });
});

describe("looking at somebody", () => {
  /** The king, who came `sinceS` ago. */
  const kingFor = (sinceS: number) => (id: string, agoS: number) =>
    id === "king" && agoS <= sinceS
      ? { feet: [3, 0, 0] as const, sinceS: sinceS - agoS }
      : null;
  const king = kingFor(99);
  const RIGHT = -Math.PI / 2;

  it("begins at its pin and ends at the next one", () => {
    const at = pinned(
      () => figureAt(0, 0),
      pinAt(2, { lookAt: "king" }),
      pinAt(6),
    );
    expect(yawOf(at(1.99, king))).toBeCloseTo(0, 9);
    expect(yawOf(at(2, king))).toBeCloseTo(0, 9);
    expect(yawOf(at(3, king))).toBeCloseTo(RIGHT, 9);
    expect(yawOf(at(5.99, king))).toBeCloseTo(RIGHT, 9);
    expect(yawOf(at(7, king))).toBeCloseTo(0, 9);
  });

  it("follows who is looked at, with the actor's own quick turns on top", () => {
    const shakes: Recorded = (t) =>
      figureAt(0, 0, 1 + 0.2 * Math.sin(2 * Math.PI * 2 * t));
    const at = pinned(shakes, pinAt(0, { lookAt: "king", turn: 0.7 }));
    const yaws = Array.from({ length: 200 }, (_, i) =>
      yawOf(at(2 + i / 100, king)),
    );
    const middle = (Math.max(...yaws) + Math.min(...yaws)) / 2;
    expect(middle).toBeCloseTo(RIGHT, 1);
    expect(Math.max(...yaws) - Math.min(...yaws)).toBeGreaterThan(0.35);
  });

  it("changes nothing while nobody is there to look at", () => {
    const at = pinned(stands, pinAt(0, { lookAt: "jester", turn: 0.4 }));
    expect(yawOf(at(3, king))).toBeCloseTo(0.4, 9);
    const on = pinned(stands, pinAt(0, { lookAt: "me", turn: 0.4 }));
    const me = { feet: [0, 0, 0] as const, sinceS: 99 };
    expect(yawOf(on(3, () => me))).toBeCloseTo(0.4, 9);
  });

  it("turns to one who comes on later, and does not snap round", () => {
    // Why this test matters: the figure looks at whoever is to come. In the
    // frame of the entrance its head would be turned by up to half a circle.
    const at = pinned(() => figureAt(0, 0), pinAt(0, { lookAt: "king" }));
    expect(yawOf(at(5))).toBeCloseTo(0, 9);
    const yaws = Array.from({ length: 17 }, (_, i) =>
      yawOf(at(5 + i / 30, kingFor(i / 30))),
    );
    expect(yaws[0]).toBeCloseTo(0, 9);
    expect(yaws.at(-1)).toBeCloseTo(RIGHT, 9);
    yaws.slice(1).forEach((yaw, i) => {
      expect(Math.abs(yaw - yaws[i]!)).toBeLessThan(0.17);
    });
  });

  it("goes on from where it had come to at a pin soon after another", () => {
    // Why this test matters: two pins may be 0.05 s apart, and the look to
    // the first one has only begun then.
    const at = pinned(
      () => figureAt(0, 0),
      pinAt(2, { lookAt: "king" }),
      pinAt(2.2),
      pinAt(2.3, { lookAt: "king" }),
    );
    const yaws = Array.from({ length: 151 }, (_, i) =>
      yawOf(at(1.5 + i / 100, king)),
    );
    yaws.slice(1).forEach((yaw, i) => {
      expect(Math.abs(yaw - yaws[i]!)).toBeLessThan(0.06);
    });
    expect(yaws.at(-1)).toBeCloseTo(RIGHT, 9);
  });

  it("asks for the actor's own turns only once a moment", () => {
    // Why this test matters: each is seven looks at the recording, in every
    // frame of a phone that also draws the camera.
    let asked = 0;
    const counted: Recorded = (t) => {
      asked += 1;
      return figureAt(0, 0, t);
    };
    const at = pinned(
      counted,
      pinAt(2, { lookAt: "king" }),
      pinAt(3, { lookAt: "king" }),
    );
    asked = 0;
    at(4, king);
    expect(asked).toBeLessThanOrEqual(8);
  });
});
