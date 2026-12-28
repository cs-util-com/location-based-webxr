/**
 * Why these tests matter: a pin is the creator's hand on the figure. It has
 * to stand where it was put, and what was acted has to stay: every step of
 * it, as long as it was, with the way from pin to pin spread evenly on top.
 */
import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { wrapAngle } from "../angle-easing";
import type { Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import { correctTake, isActedAtBase, type Held } from "./pins";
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

  // Why this test matters: what the phone takes for the floor may be a sofa.
  // Whoever puts a figure lower sees where it belongs.
  it("goes as low as it is put", () => {
    const at = pinned(stands, pinAt(1, { shift: [0, -0.4, 0] }));
    expect(at(1).feet[1]).toBeCloseTo(-0.4, 9);
    expect(at(5).feet[1]).toBeCloseTo(-0.4, 9);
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
    const older = pinnedTake(walks, sofa);
    const on = goneOn(from(walks, 4), older.heldAt(4))!;
    for (const t of [0, 0.5, 2]) near(on(t, nobody), older(4 + t, nobody));
    expect(on(6, nobody).feet[1]).toBeCloseTo(0.4, 9);
  });

  it("goes on with what is reached on the way to the next pin", () => {
    const to = pinAt(9, { shift: [3, 0, 0], turn: 0.05, size: 2 });
    const older = pinnedTake(walks, HERE, to);
    const on = goneOn(from(walks, 5), older.heldAt(5))!;
    near(on(0, nobody), older(5, nobody));
    const [x] = on(0, nobody).feet;
    expect(x).toBeGreaterThan(1.5);
    expect(x).toBeLessThan(2.5);
  });

  it("goes over to its own first pin from there, evenly", () => {
    const own = pinAt(3, { shift: [5, 0, 0] });
    const pinnedOne = pinnedTake(stands, HERE);
    for (const [start, x] of [
      [pinnedOne.heldAt(2), 1],
      [null, 0],
    ] as const) {
      const on = goneOn(stands, start, own)!;
      for (const [t, wayM] of [
        [-5, x],
        [0, x],
        [1.5, (x + 5) / 2],
        [3, 5],
        [9, 5],
      ] as const)
        expect(on(t, nobody).feet[0]).toBeCloseTo(wayM + stands(t).feet[0], 9);
    }
  });

  // Why this test matters: what the older take was turned about may be far
  // away. Turned back about that place, this one would fly in a wide arc.
  it("turns where it stands on its way to its own pin", () => {
    const far = pinnedTake(walks, pinAt(0, { turn: 2 })).heldAt(9);
    const on = goneOn(from(walks, 9), far, pinAt(4))!;
    const steps = Array.from({ length: 41 }, (_, i) => on(i / 10, nobody).feet);
    const straight = Math.hypot(
      steps[40]![0] - steps[0]![0],
      steps[40]![2] - steps[0]![2],
    );
    const way = steps.slice(1).reduce((sum, [x, , z], i) => {
      return sum + Math.hypot(x - steps[i]![0], z - steps[i]![2]);
    }, 0);
    expect(way).toBeLessThan(straight + 4 + 0.01);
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
  // Also where the base has put it below the floor.
  const down = { ...base, shift: [0, -5, 1] as const };
  expect(isActedAtBase(down, [0, 0, 0.9])).toBe(false);
  expect(isActedAtBase(down, [0, -4, 0.9])).toBe(true);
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

describe("between two pins", () => {
  const FROM = { shift: [1, 0, 0], size: 1, nod: 0, roll: 0.2 } as const;
  const TO = { shift: [3, 0.8, -2], size: 4, nod: 0.4, roll: 0 } as const;

  // Why this test matters: a figure that stays, and is at the next pin all of
  // a sudden, is what nobody expects who has ever set two pins.
  it.each([
    ["stands", stands],
    ["walks", walks],
  ])("the change is spread evenly where it %s", (_, recorded) => {
    const at = pinned(recorded, pinAt(2, FROM), pinAt(10, TO));
    for (const [t, k] of [
      [0, 0],
      [2, 0],
      [4, 0.25],
      [6, 0.5],
      [9, 0.875],
      [10, 1],
      [12, 1],
    ] as const) {
      const now = at(t);
      now.feet.forEach((v, axis) => {
        const [a, b] = [FROM.shift[axis]!, TO.shift[axis]!];
        const acted = recorded(t).feet[axis]!;
        expect(v).toBeCloseTo(acted + a + (b - a) * k, 9);
      });
      // Twice as large halfway to four times as large.
      expect(now.size).toBeCloseTo(4 ** k, 9);
      const { pitch, roll } = turnsOf(now.head.rotation);
      const nods = turnsOf(recorded(t).head.rotation).pitch;
      expect(pitch).toBeCloseTo(nods + 0.4 * k, 9);
      expect(roll).toBeCloseTo(0.2 * (1 - k), 9);
    }
  });

  it("turns evenly, the short way", () => {
    const at = pinned(
      () => figureAt(0, 0),
      pinAt(0, { turn: 3 }),
      pinAt(4, { turn: -3 }),
    );
    const short = 2 * Math.PI - 6;
    for (const t of [0, 1, 2, 3, 4]) {
      const turned = yawOf(at(t)) - 3 - (short * t) / 4;
      expect(Math.cos(turned)).toBeCloseTo(1, 12);
    }
  });

  // Why this test matters: a squirrel that ran over the whole sofa ran on the
  // spot after it had been lifted onto it.
  it.each([
    ["one pin that raises it", [pinAt(1, { shift: [0, 0.5, 0] })]],
    [
      "pins at two heights",
      [
        pinAt(1, { shift: [0, 0.5, 0] }),
        pinAt(9, { shift: [0, 1.2, 0], size: 0.5 }),
      ],
    ],
  ])("every step stays as long as it was acted with %s", (_, pins) => {
    const at = pinned(walks, ...pins);
    for (let t = 0; t < 10; t += 0.5) {
      expect(at(t).feet[2]).toBeCloseTo(-t, 9);
    }
  });

  // Why this test matters: halfway between two opposite directions the mean of
  // both ways is no way at all.
  it("its steps stay as long while it is turned round", () => {
    /** To and fro, a step a second. */
    const paces: Recorded = (t) => figureAt(Math.sin(Math.PI * t), 0);
    const at = pinned(paces, pinAt(0), pinAt(40, { turn: 3 }));
    for (const t of [0.5, 10.5, 20.5, 30.5]) {
      const [a, b] = [at(t).feet, at(t + 1).feet];
      expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeCloseTo(2, 1);
    }
  });

  it("goes on from the pin in the middle without a halt", () => {
    const at = pinned(
      () => figureAt(0, 0),
      ...[0, 1, 2].map((s) => pinAt(s, { shift: [s, 0, 0] })),
    );
    for (let t = 0; t <= 2; t += 0.1) expect(at(t).feet[0]).toBeCloseTo(t, 9);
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

  // Why this test matters: both turns add up to more than half a circle where
  // the pins turn the figure the other way meanwhile. The short way round is
  // then another one than at the start, and the head would snap by a third of
  // a circle in one frame.
  it.each([-0.4, -0.16, 0, 0.2])(
    "does not snap round when that one comes on %s s after the pin",
    (cameS) => {
      const at = pinned(
        () => figureAt(0, 0, -0.891521),
        pinAt(0, { lookAt: "king", turn: 2.462352 }),
        pinAt(1.6, { turn: -0.679236 }),
      );
      const frames = Array.from({ length: 1200 }, (_, i) =>
        yawOf(at(i / 1000, kingFor(i / 1000 - cameS))),
      );
      const steps = frames
        .slice(1)
        .map((yaw, i) => Math.abs(wrapAngle(yaw - frames[i]!)));
      // Two looks at once, each half a circle within half a second.
      const mostS = 2 * ((1.5 * Math.PI) / 0.5);
      expect(Math.max(...steps)).toBeLessThan(mostS / 1000);
      expect(wrapAngle(frames.at(-1)! - RIGHT)).toBeCloseTo(0, 9);
    },
  );

  // Why this test matters: a second pin that looks at the same one begins its
  // look while the first is still led round to who has just come. Were that
  // counted for the second look alone, the head would snap round once more.
  it.each([-0.2, 0.1, 0.2, 0.35])(
    "does not snap round between two pins for one who comes on at %s s",
    (cameS) => {
      for (const turn of [-2.5, -2, 2, 2.5]) {
        const at = pinned(
          () => figureAt(0, 0, 1),
          pinAt(0, { lookAt: "king", turn }),
          pinAt(0.3, { lookAt: "king" }),
        );
        const frames = Array.from({ length: 1200 }, (_, i) =>
          yawOf(at(i / 1000, kingFor(i / 1000 - cameS))),
        );
        const steps = frames
          .slice(1)
          .map((yaw, i) => Math.abs(wrapAngle(yaw - frames[i]!)));
        expect(Math.max(...steps)).toBeLessThan(0.03);
        expect(wrapAngle(frames.at(-1)! - RIGHT)).toBeCloseTo(0, 9);
      }
    },
  );

  it("does not snap round where looks overlap in a row", () => {
    // Why this test matters: a look is over while the next two still run. The
    // side on which these go on must not depend on whether it still counts.
    const at = pinned(
      () => figureAt(0, 0, 2.374166),
      pinAt(0, { lookAt: "king", turn: 0.348488 }),
      pinAt(0.227922, { lookAt: "king", turn: -2.357531 }),
      pinAt(0.513997, { lookAt: "king", turn: 0.95533 }),
      pinAt(0.596662, { lookAt: "king", turn: 2.428398 }),
    );
    const frames = Array.from({ length: 1200 }, (_, i) =>
      yawOf(at(i / 1000, kingFor(i / 1000 - 0.034576))),
    );
    frames.slice(1).forEach((yaw, i) => {
      expect(Math.abs(wrapAngle(yaw - frames[i]!))).toBeLessThan(0.05);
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

  it("asks once a moment also in a long row of close pins", () => {
    // Why this test matters: each look of the row begins from the ones before
    // it. Asked for anew by each, twenty pins would be 1800 looks a frame.
    let asked = 0;
    const counted: Recorded = (t) => {
      asked += 1;
      return figureAt(0, 0, t);
    };
    const row = Array.from({ length: 20 }, (_, i) =>
      pinAt(0.3 * i, { lookAt: "king" }),
    );
    const at = pinned(counted, ...row);
    asked = 0;
    at(5.9, king);
    expect(asked).toBeLessThanOrEqual(8 * 21);
  });
});
