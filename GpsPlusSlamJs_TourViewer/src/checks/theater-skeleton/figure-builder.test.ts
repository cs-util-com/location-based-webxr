/**
 * Why these tests matter: the mesh follows a finger on a slow phone only when
 * it is coarse, and it must not stay so. Limits that belong to an earlier
 * skeleton would let a figure fold.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { scaledImage } from "../../characters/rgba-image";
import { stepFigure } from "../../test-support/step-figure";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { cutTo, pixelsOfDrawn } from "../../test-support/shape-pixels";
import type { Pixels } from "../../theater/figure-picture";
import type { FigureLimits } from "../../theater/figure-player";
import type * as FigurePoses from "../../theater/figure-poses";
import { planSheet } from "../../theater/library-sheet";
import { withPoint, type Skeleton } from "../../theater/skeleton";
import { seenStep } from "../../theater/step-guess";
import { DRAWN_FIGURES } from "./drawn-figures";
import {
  createFigureBuilder,
  type BuiltFigure,
  type FigureBuilder,
} from "./figure-builder";

// One movement is enough for the order of the work: each more is measured for
// up to a second on a slow machine, and the measuring has tests of its own.
vi.mock("../../theater/figure-poses", async (original) => {
  const all = await original<typeof FigurePoses>();
  return { ...all, POSES: all.POSES.filter(({ id }) => id === "strike") };
});

const whole = pixelsOfDrawn(DRAWN_FIGURES[0]!);
const cut = cutTo(whole, planSheet([whole])!.box);
// Small, since the work grows with the square of the rows, and all here is
// about the order of it. More rows than the coarse mesh looks at.
const pixels = scaledImage(cut, 120 / cut.height) as Pixels;
const look = {
  hasMouths: false,
  uvOf: (x: number, y: number) => [x, y] as const,
};
const first = madeSkeleton();
const other = withPoint(first, "handR", [-0.2, 0.5], 0.8);

let found: FigureLimits[] = [];
let clock = 0;
beforeEach(() => {
  found = [];
  // Each look at the clock is a millisecond later, however fast the machine.
  clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => ++clock);
});
afterEach(() => vi.restoreAllMocks());

const builder = (): FigureBuilder =>
  createFigureBuilder(pixels, look, (limits) => found.push(limits));
const pointsOf = (built: BuiltFigure | null): number =>
  built!.geometry.skin.count;
/** Works until the limits are known. */
function measured(work: FigureBuilder): BuiltFigure {
  const before = found.length;
  for (;;) {
    const built = work.work(1000);
    if (found.length > before) return built!;
  }
}
/** A builder that has made and measured `first`. */
function ready(): { work: FigureBuilder; fine: BuiltFigure } {
  const work = builder();
  work.want(first, 1, false);
  return { work, fine: measured(work) };
}

it("stands still until it is known what the figure bears", () => {
  const work = builder();
  expect(work.work(1000)).toBeNull();
  work.want(first, 1, false);
  expect(work.work(1000)!.player).toBeNull();
  expect(measured(work).player).not.toBeNull();
  expect(work.work(1000)).toBeNull();
});

it("is coarse while a finger moves a point, and fine when it left", () => {
  const { work, fine } = ready();
  work.want(other, 1, true);
  const coarse = work.work(1000);
  expect(pointsOf(coarse)).toBeLessThan(pointsOf(fine));
  // It moves by what it bore before, and nothing is measured.
  expect(coarse!.player).not.toBeNull();
  expect(work.work(1000)).toBeNull();
  work.want(other, 1, false);
  expect(pointsOf(work.work(1000))).toBeGreaterThan(pointsOf(coarse));
  measured(work);
  expect(found).toHaveLength(2);
});

// Why: a drawing that is bent takes over from the first one in the middle of a
// movement. Without its mesh, or with that of another skeleton, it would jump.
it("makes the drawings that are bent last, and none while a finger moves", () => {
  const frame = { high: 1.1, above: 0.1, under: 0 };
  const strike = { id: "strike" as const, pixels, look, frame };
  const work = createFigureBuilder(pixels, look, (l) => found.push(l), [
    strike,
  ]);
  const all = (): BuiltFigure => {
    let built: BuiltFigure | null = null;
    while (!work.isDone()) built = work.work(1000) ?? built;
    return built!;
  };
  work.want(first, 1, false);
  expect(measured(work).own.size).toBe(0);
  expect(work.isDone()).toBe(false);
  const strikes = all().own.get("strike")!;
  // The same skeleton: a hand is where it is on the first drawing.
  const [, , hand] = strikes.skin.joints.armR;
  const high = 1 - first.points.handR[1] - strikes.skin.below * frame.high;
  expect(hand![1] * frame.high).toBeCloseTo(high, 5);
  work.want(other, 1, true);
  expect(work.work(1000)!.own.size).toBe(0);
  expect(work.isDone()).toBe(true);
  work.want(other, 1, false);
  expect(all().own.get("strike")).not.toBe(strikes);
});

it("rests after a coarse mesh, but not when the finger leaves", () => {
  const { work } = ready();
  const more = (x: number): Skeleton =>
    withPoint(first, "handR", [x, 0.5], 0.8);
  work.want(other, 1, true);
  expect(work.work(8)).not.toBeNull();
  // As if that mesh had taken long.
  clock -= 1;
  work.want(more(-0.21), 1, true);
  expect(work.work(8)).toBeNull();
  clock += 100;
  expect(work.work(8)).not.toBeNull();
  clock -= 1;
  work.want(more(-0.22), 1, false);
  expect(work.work(8)).not.toBeNull();
});

it("drops the measuring of a skeleton that is no longer wanted", () => {
  const work = builder();
  work.want(first, 1, false);
  work.work(1);
  work.work(1);
  expect(found).toHaveLength(0);
  work.want(other, 1, false);
  work.work(1);
  measured(work);
  expect(work.work(1000)).toBeNull();
  expect(found).toHaveLength(1);
});

it("keeps the mesh and measures again for another strength", () => {
  const { work, fine } = ready();
  work.want(first, 1.8, false);
  expect(work.work(1000)!.geometry).toBe(fine.geometry);
  measured(work);
  expect(found[1]).not.toEqual(found[0]);
});

// Why: whoever drags the slider looks at the walk. If the drawing of the step
// went away until all is measured again, the figure would jump to its front.
it("keeps the drawing of a step for another strength, not for another skeleton", () => {
  const small = scaledImage(stepFigure(), 120 / 420) as Pixels;
  const seen = seenStep(small)!;
  const step = { seen, look, frame: { high: 1, above: 0, under: 0 } };
  const work = createFigureBuilder(pixels, look, (l) => found.push(l), [], {
    ...{ seed: 3, step },
  });
  work.want(first, 1, false);
  expect(measured(work).own.has("walking")).toBe(false);
  while (!work.isDone()) work.work(1000);
  work.want(first, 1.8, true);
  const kept = work.work(1000)!.own.get("walking");
  expect(kept).toBeDefined();
  work.want(first, 1.6, false);
  expect(work.work(1000)!.own.get("walking")).toBe(kept);
  while (!work.isDone()) work.work(1000);
  work.want(other, 1.6, false);
  expect(work.work(1000)!.own.size).toBe(0);
});
