/**
 * Why these tests matter: a cut that is seen tells everybody that a sentence
 * was said twice, and one that changes a take without a cut spoils the best
 * way to act: in one go. What "seen" means is measured sixty times a second,
 * against what the actor does without a cut.
 */
import { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import {
  acted,
  BEHIND_S,
  crossFade,
  holdStill,
  KING,
  measure,
  putBeside,
  spliced,
  SQUIRREL,
  type Measured,
  type Moving,
} from "../test-support/cut-measure";
import { headingOf } from "./figure-place";
import { chooseCut, silenceAround, softCuts } from "./soft-cut";
import { HEAD_MOTIONS } from "./synthetic-head-motion";

const own = HEAD_MOTIONS.map((motion) => {
  const moving = acted(motion, KING);
  return measure(moving, moving, 0, 6);
});
/** The most that any of the motions does by itself. */
const most = (key: keyof Measured): number =>
  Math.max(...own.map((one) => one[key]));

const worst = (all: readonly Measured[], key: keyof Measured): number =>
  Math.max(...all.map((one) => one[key]));

type Way = (
  before: Moving,
  after: Moving,
  a: number,
  b: number,
) => (s: number) => ReturnType<Moving>;

const soft =
  (headM = KING.headM): Way =>
  (before, after, a, b) => {
    const cut = { fromS: a, toS: BEHIND_S + b };
    const seen = softCuts(spliced(before, after), [cut], headM);
    return (s) => seen(s < 0 ? a + s : cut.toS + s)!;
  };

/** Every pair of motions, cut at some moments, with these differences. */
function over(
  way: Way,
  awayM: number,
  turnDeg: number,
  size = KING,
): Measured[] {
  return HEAD_MOTIONS.flatMap((x) =>
    HEAD_MOTIONS.flatMap((y) =>
      [0, 1, 2].map((i) => {
        const [a, b] = [1.03 + i * 0.77, 1.11 + i * 0.83];
        const before = acted(x, size);
        const after = putBeside(acted(y, size), b, before(a), awayM, turnDeg);
        return measure(way(before, after, a, b), (s) => after(b + s));
      }),
    ),
  );
}

describe("going over a cut", () => {
  // Every difference that is asked for: no picture may stand out from the one
  // before by twice of what a person does anyway. It comes near that only
  // where a nod is cut at its fastest.
  it.each([
    [0, 0],
    [0.05, 10],
    [0.25, 45],
    [0.5, 90],
    [1, 135],
    [1, 180],
  ])("has no jump at %d m and %d degrees", (awayM, turnDeg) => {
    const all = over(soft(), awayM, turnDeg);
    expect(worst(all, "stepM")).toBeLessThan(2 * most("stepM"));
    expect(worst(all, "stepDeg")).toBeLessThan(2 * most("stepDeg"));
    expect(worst(all, "push")).toBeLessThan(1.5 * most("push"));
    expect(worst(all, "turnPush")).toBeLessThan(1.5 * most("turnPush"));
  });

  // Why the difference is faded out and the two movements are not: these are
  // the numbers the choice rests on.
  it("is softer than a cross fade and than holding still", () => {
    const cross: Way = (...cut) => crossFade(...cut, 1.2);
    const hold: Way = (...cut) => holdStill(...cut, 0.4);
    const turned = over(cross, 0.05, 180);
    // Halfway round, the short way from the one to the other changes sides.
    expect(worst(turned, "stepDeg")).toBeGreaterThan(90);
    expect(worst(over(soft(), 0.05, 180), "stepDeg")).toBeLessThan(13);
    const pushOf = (way: Way): number =>
      over(way, 0.05, 10)
        .map(({ push }) => push)
        .sort((a, b) => a - b)[37]!;
    expect(pushOf(hold)).toBeGreaterThan(1.3 * pushOf(soft()));
  });

  // Feet that glide show at once. What is larger moves all that follows.
  it.each([
    [KING, 0.0952],
    [SQUIRREL, 0.0168],
  ])("lets the feet glide only a little, for each size", (size, mostM) => {
    const still: Moving = acted("look", size);
    for (const awayM of [0.01, 0.1, 0.5, 1]) {
      const after = putBeside(still, 2, still(1), awayM, 0);
      const way = soft(size.headM)(still, after, 1, 2);
      const { slideM } = measure(way, (s) => after(2 + s));
      expect(slideM).toBeCloseTo(Math.min(awayM, mostM), 3);
    }
  });

  // The turn is where the actor looks: it must not stay wrong, or the figure
  // speaks to the wall for the rest of the scene.
  it("looks where the actor looked once it is over", () => {
    const before = acted("look", KING);
    const after = putBeside(acted("lean", KING), 1, before(1), 0.6, 150);
    const all = spliced(before, after);
    const cut = { fromS: 1, toS: BEHIND_S + 1 };
    const seen = softCuts(all, [cut], KING.headM);
    const [during, over] = [cut.toS + 0.6, cut.toS + 1.21];
    expect(seen(over)!.head).toEqual(all(over).head);
    expect(seen(during)!.head).not.toEqual(all(during).head);
  });

  // Small turns are over within the pause between two sentences; a large one
  // at the same pace would look like a twitch.
  it.each([
    [10, 0.4],
    [60, 0.4],
    [90, 0.59],
    [180, 1.18],
  ])("takes its time for a turn of %d degrees", (turnDeg, lengthS) => {
    const still: Moving = () => acted("hop", KING)(0.5);
    const after = putBeside(still, 0, still(0), 0, turnDeg);
    const way = soft()(still, after, 0, 0);
    const offAt = (s: number) =>
      Math.abs(headingOf(way(s).head) - headingOf(after(s).head));
    expect(offAt(lengthS - 0.05)).toBeGreaterThan(1e-4);
    expect(offAt(lengthS + 0.01)).toBeLessThan(1e-9);
  });

  // Half round there are two ways. The one against a turn that is going on
  // would stop the figure and pull it back.
  it("goes on the way it was turning", () => {
    const yaw = (degrees: number) => {
      const half = (degrees * Math.PI) / 360;
      return [0, Math.sin(half), 0, Math.cos(half)] as const;
    };
    const turning =
      (from: number, rate: number): Moving =>
      (t) => ({
        feet: [0, 0, 0],
        head: { position: [0, 1.36, 0], rotation: [...yaw(from + rate * t)] },
      });
    for (const rate of [150, -150]) {
      const way = soft()(
        turning(0, rate),
        turning(rate > 0 ? 170 : 190, 0),
        0,
        0,
      );
      const early = headingOf(way(0.1).head);
      expect(Math.sign(early)).toBe(Math.sign(rate));
      const other = soft()(
        turning(0, rate),
        turning(rate > 0 ? 190 : 170, 0),
        0,
        0,
      );
      expect(Math.sign(headingOf(other(0.1).head))).toBe(Math.sign(rate));
    }
  });

  // Several repeats of one sentence follow within a second.
  it("goes over a cut while the one before is not over yet", () => {
    const at = (x: number, turn: number): Moving =>
      putBeside(acted("look", KING), 0, acted("look", KING)(0), x, turn);
    const pieces = [at(0, 0), at(0.05, 60), at(0.02, -50)];
    const seen = softCuts(
      (t) => pieces[Math.min(2, Math.floor(t / 10))]!(t % 10),
      [
        { fromS: 1, toS: 11 },
        { fromS: 11.15, toS: 21 },
      ],
      KING.headM,
    );
    const inScene: Moving = (s) =>
      seen(s < 1 ? s : s < 1.15 ? 10 + s : 19.85 + s)!;
    const all = measure(inScene, inScene, 0.5, 3);
    expect(all.stepDeg).toBeLessThan(most("stepDeg"));
    expect(all.stepM).toBeLessThan(most("stepM"));
  });

  // The place where the actor stood is kept in sight: what was moved at one
  // cut is not added up over the cuts.
  it("stays where the actor is, however many cuts there are", () => {
    const wander = [0, 0.4, 0.1, 0.5, 0, 0.3];
    const seen = softCuts(
      (t) => ({
        ...acted("look", KING)(0),
        feet: [wander[Math.floor(t / 10)]!, 0, 0],
      }),
      wander.slice(1).map((_, i) => ({ fromS: i * 10 + 5, toS: i * 10 + 12 })),
      KING.headM,
    );
    for (const [i, x] of wander.entries()) {
      const off = Math.abs(seen(i * 10 + 4.9)!.feet[0] - x);
      expect(off).toBeLessThanOrEqual(0.5);
    }
    // Back near to where it is seen, it stands exactly where it stood.
    expect(Math.abs(seen(44.9)!.feet[0] - 0)).toBeLessThan(0.12);
  });

  // A phone that finds its place again jumps. That is no speed: carried on,
  // it would throw the figure through the room.
  it("does not carry on a jump of the phone at the cut", () => {
    const still = acted("look", KING)(0);
    const seen = softCuts(
      (t) => ({ ...still, feet: [t > 0.98 && t < 5 ? 0.5 : 0, 0, 0] }),
      [{ fromS: 1, toS: 10 }],
      KING.headM,
    );
    for (let s = 0; s < 1; s += 0.01) {
      const x = seen(10 + s)!.feet[0];
      expect(x).toBeGreaterThan(0.4);
      expect(x).toBeLessThanOrEqual(0.5);
    }
  });

  // A figure without a number for its turn is not drawn at all.
  it("has a turn also where the difference is next to nothing", () => {
    const at = (x: number) => ({
      feet: [0, 0, 0] as const,
      head: { position: [0, 1, 0] as const, rotation: [x, 0, 0, 1] as const },
    });
    const seen = softCuts(
      (t) => at(t < 5 ? 1e-310 : 0),
      [{ fromS: 1, toS: 10 }],
      KING.headM,
    );
    expect(seen(10.1)!.head.rotation).toEqual([
      ...[expect.closeTo(0, 12), 0, 0],
      1,
    ]);
  });

  // Nothing is known on one side: it plays on as it was recorded.
  it("leaves what it cannot see as it is", () => {
    const figure = acted("look", KING)(0);
    const seen = softCuts(
      (t) => (t < 5 ? null : figure),
      [{ fromS: 1, toS: 10 }],
      KING.headM,
    );
    expect(seen(0)).toBeNull();
    expect(seen(10)).toBe(figure);
  });
});

// Why these tests matter: in a rest that was made shorter the actor went on to
// another place. Moved to where it was before, all that follows would be played
// beside the marks it was acted at.
describe("a cut whose place fades out whole", () => {
  const [A, B] = [acted("look", KING), acted("lean", KING)];
  const far = (awayM: number, turnDeg: number) =>
    spliced(A, putBeside(B, 1, A(1), awayM, turnDeg));
  const cut = { fromS: 1, toS: BEHIND_S + 1 };
  const isOverAt = (all: Moving, more: { quietS: number; untilS?: number }) => {
    const seen = softCuts(all, [{ ...cut, ...more }], KING.headM);
    let s = 0;
    // To the last bit: it is the very figure that was recorded.
    while (
      s < 9 &&
      JSON.stringify(seen(cut.toS + s)) !== JSON.stringify(all(cut.toS + s))
    )
      s += 0.01;
    return s;
  };

  it("moves nothing once it is over", () => {
    const all = far(3, 0);
    expect(isOverAt(all, { quietS: 0.2 })).toBeCloseTo(0.4, 1);
    const seen = softCuts(all, [{ ...cut, quietS: 0.2 }], KING.headM);
    expect(seen(cut.toS)!.feet[0]).toBeCloseTo(all(1).feet[0], 9);
    expect(seen(cut.toS + 5)).toStrictEqual(all(cut.toS + 5));
  });

  // At the pace of a walk where there is time for it, and else no longer than
  // half as long again as nobody speaks.
  it.each([
    [0.1, 5, 0.4],
    [1, 5, 1.25],
    [3, 5, 3.75],
    [3, 1, 1.5],
    [9, 0.4, 0.6],
  ])("takes for %d m in %d quiet seconds %d s", (awayM, quietS, lengthS) => {
    expect(isOverAt(far(awayM, 0), { quietS })).toBeCloseTo(lengthS, 1);
  });

  it("is over at the second it is told, also when that comes early", () => {
    for (const lengthS of [0.05, 0.3, 1]) {
      const untilS = cut.toS + lengthS;
      const all = far(9, 170);
      const seen = softCuts(all, [{ ...cut, quietS: 5, untilS }], KING.headM);
      expect(seen(untilS)).toStrictEqual(all(untilS));
      expect(seen(untilS - 0.01)).not.toStrictEqual(all(untilS - 0.01));
    }
  });
});

describe("where to cut", () => {
  const silent = { fromS: 2, toS: 2.6 };
  const behind = { fromS: BEHIND_S + 3, toS: BEHIND_S + 3.6 };

  const differs = (moving: Moving, a: number, b: number): number =>
    new Quaternion(...moving(a).head.rotation).angleTo(
      new Quaternion(...moving(b).head.rotation),
    );

  // Two tries of one sentence are often acted alike, only not at the same
  // pace: where the figure stands and moves the same nothing has to fade.
  it.each(HEAD_MOTIONS)(
    "finds the moment at which %s goes on by itself",
    (x) => {
      const moving = acted(x, KING);
      // What is seen at 2.25 comes again at 3.37.
      const again = putBeside(moving, 2.25, moving(2.25), 0, 0);
      const all = spliced(moving, (t) => again(t - 1.12));
      const cut = chooseCut(all, silent, behind, KING.headM)!;
      expect(differs(all, cut.fromS, cut.toS)).toBeLessThan(0.05);
      const [from, to] = [all(cut.fromS), all(cut.toS)];
      expect(Math.abs(from.feet[2] - to.feet[2])).toBeLessThan(0.02);
    },
  );

  // A figure that stands still leaves every choice: then the pause decides.
  it("makes the pause that is asked for where all moments are alike", () => {
    const figure = acted("look", KING)(0);
    for (const pauseS of [0.2, 0.4, 0.7, 1]) {
      const { fromS, toS } = chooseCut(
        () => figure,
        silent,
        behind,
        KING.headM,
        { pauseS },
      )!;
      expect(fromS - silent.fromS + behind.toS - toS).toBeCloseTo(pauseS, 6);
    }
  });

  it("takes all of two silences that are shorter than the pause", () => {
    const cut = chooseCut(
      acted("look", KING),
      { fromS: 2, toS: 2.1 },
      { fromS: 5, toS: 5.05 },
      KING.headM,
      { spareS: 0 },
    );
    expect(cut!.fromS).toBeCloseTo(2.1, 6);
    expect(cut!.toS).toBeCloseTo(5, 6);
  });

  it("finds none in a silence that is none", () => {
    const moving = acted("look", KING);
    const wrong = { fromS: 2, toS: 1 };
    expect(chooseCut(moving, wrong, behind, KING.headM)).toBeNull();
    expect(chooseCut(moving, silent, wrong, KING.headM)).toBeNull();
  });

  // Also a phone that never knew its place leaves a voice to be cut.
  it("still cuts where the figure is not known", () => {
    const { fromS, toS } = chooseCut(() => null, silent, behind, 1)!;
    expect(fromS - silent.fromS + behind.toS - toS).toBeCloseTo(0.4, 6);
  });

  // The breath before a word and the end of its last sound are quiet and
  // still belong to it.
  it("finds the silence around a moment, and keeps off the words", () => {
    const voice = (t: number): number => (t > 1 && t < 2 ? 0 : 0.8);
    const found = silenceAround(voice, 1.4)!;
    expect(found.fromS).toBeGreaterThan(1.04);
    expect(found.fromS).toBeLessThan(1.09);
    expect(found.toS).toBeGreaterThan(1.91);
    expect(found.toS).toBeLessThan(1.96);
    expect(silenceAround(voice, 0.5)).toBeNull();
    expect(silenceAround(() => 0, 9, { mostS: 2 })).toEqual({
      fromS: 7,
      toS: 11,
    });
  });
});
