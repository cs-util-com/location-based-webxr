/**
 * Why these tests matter: the mesh follows a finger on a slow phone only when
 * it is coarse, and it must not stay so. Limits that belong to an earlier
 * skeleton would let a figure fold.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { cutTo, pixelsOfDrawn } from "../../test-support/shape-pixels";
import type { FigureLimits } from "../../theater/figure-player";
import { planSheet } from "../../theater/library-sheet";
import { withPoint, type Skeleton } from "../../theater/skeleton";
import { DRAWN_FIGURES } from "./drawn-figures";
import {
  createFigureBuilder,
  type BuiltFigure,
  type FigureBuilder,
} from "./figure-builder";

const whole = pixelsOfDrawn(DRAWN_FIGURES[0]!);
const pixels = cutTo(whole, planSheet([whole])!.box);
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
