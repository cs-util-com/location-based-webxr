/**
 * Why these tests matter: the slider and a save change the walk while it is
 * looked at. A step that gets shorter by moving the slider there and back, or a
 * character that walks another way after a reload, is seen at once and explained
 * by nothing on the page.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scaledImage } from "../../characters/rgba-image";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { standingFigure, stepFigure } from "../../test-support/step-figure";
import type { Pixels } from "../../theater/figure-picture";
import type { FigureLimits } from "../../theater/figure-player";
import type * as FigurePoses from "../../theater/figure-poses";
import { seenStep } from "../../theater/step-guess";
import {
  createFigureBuilder,
  type BuiltFigure,
  type FigureBuilder,
} from "./figure-builder";

// Only the walk is looked at here, and each more movement takes its time.
vi.mock("../../theater/figure-poses", async (original) => {
  const all = await original<typeof FigurePoses>();
  return { ...all, POSES: all.POSES.filter(({ id }) => id === "walking") };
});

const small = (pixels: Pixels): Pixels =>
  scaledImage(pixels, 120 / 420) as Pixels;
const look = {
  hasMouths: false,
  uvOf: (x: number, y: number) => [x, y] as const,
};
const skeleton = madeSkeleton();
const ASIDE = 0.9;

let found: FigureLimits[] = [];
let work: FigureBuilder;
function done(): BuiltFigure {
  let built: BuiltFigure | null = null;
  while (!work.isDone()) built = work.work(1000) ?? built;
  return built!;
}
const walkOf = ({ player }: BuiltFigure, second = 1) =>
  player!("walking", second, ASIDE).moment.walk!;

beforeEach(() => {
  found = [];
  const seen = seenStep(small(stepFigure()))!;
  const step = { seen, look, frame: { high: 1, above: 0, under: 0 } };
  const front = small(standingFigure());
  work = createFigureBuilder(front, look, (l) => found.push(l), [], {
    ...{ seed: 3, step },
  });
  work.want(skeleton, 1, false);
});

describe("the step while the slider moves", () => {
  it("is as long as before once the slider is back, by whatever way", () => {
    const before = walkOf(done());
    expect(before.step).toBeGreaterThan(0.01);
    for (const strength of [1.8, 1.4, 0.3, 1.8]) {
      work.want(skeleton, strength, false);
      // Moved on before anything is measured again.
      const now = walkOf(work.work(0)!);
      expect(now.borne.legs.strength).toBeLessThanOrEqual(1 + 1e-9);
    }
    work.want(skeleton, 1, false);
    const after = walkOf(work.work(0)!);
    expect(after.step).toBeCloseTo(before.step, 9);
    expect(after.borne.upper.strength).toBeCloseTo(
      before.borne.upper.strength,
      9,
    );
  });
});

// Why: a sheet that could not be saved has the key of its file. Once it is
// saved it is a character with a key of its own, which counts after a reload.
describe("another seed", () => {
  it("is measured, and then walked, in both drawings", () => {
    const before = done();
    work.walkAs(8);
    expect(work.isDone()).toBe(false);
    const now = done();
    expect(found.map(({ walk }) => walk.seed)).toEqual([3, 8]);
    expect(walkOf(now).ask.seed).toBe(8);
    expect(now.player!("walking", 1, 0).moment.walk!.ask.seed).toBe(8);
    // The mesh is the same: only how it walks is another.
    expect(now.geometry).toBe(before.geometry);
  });

  it("changes nothing when it is the same, or nobody is there yet", () => {
    done();
    work.walkAs(3);
    expect(work.isDone()).toBe(true);
    expect(work.work(0)).toBeNull();
  });
});
