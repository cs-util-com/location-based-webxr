/**
 * Why these tests matter: a drawing that is taken for one in the stance of the
 * first is bent by that one's skeleton. A lunge that was bent so would be
 * torn, and a strike that differs only in its face would stand still in the
 * middle of its movement. The sheets go through the maker's own cut, which
 * halves the lower drawings and puts their legs in the middle.
 */
import { expect, it } from "vitest";
import { CUT_SETTINGS } from "../characters/cut-settings";
import { BASELINE } from "../characters/sheet-align";
import { analyzeSheet } from "../characters/sheet-analyze";
import {
  gridSheet,
  type StanceSpec,
} from "../characters/test-support/grid-sheet";
import type { RgbaImage } from "../characters/rgba-image";
import type { Pixels } from "./figure-picture";
import { findHead } from "./head-finder";
import { SAME_STANCE, stanceOf } from "./stance";

interface Case {
  readonly name: string;
  /** `null`: the stance that older sheets have there. */
  readonly stance: StanceSpec | null;
  /** Parts of the cell: 0.024 is 3 % of the figure's height. */
  readonly moved?: readonly [number, number];
  readonly isSame: boolean;
}
const hasLines = true;
/** Three to a sheet: strike, cast and guard. */
const SHEETS: readonly (readonly [Case, Case, Case])[] = [
  [
    { name: "another face", stance: { headWide: 1.15 }, isSame: true },
    { name: "lines", stance: { hasLines }, isSame: true },
    {
      ...{ name: "3 % aside", stance: { hasLines }, isSame: true },
      moved: [0.024, 0],
    },
  ],
  [
    {
      ...{ name: "3 % higher", stance: { hasLines }, isSame: true },
      moved: [0, -0.024],
    },
    { name: "3 % larger", stance: { hasLines, size: 1.03 }, isSame: true },
    { name: "3 % smaller", stance: { hasLines, size: 0.97 }, isSame: true },
  ],
  [
    { name: "free arm 5", stance: { armTurn: 5 }, isSame: true },
    { name: "free arm 20", stance: { armTurn: 20 }, isSame: true },
    { name: "free arm 40", stance: { armTurn: 40 }, isSame: true },
  ],
  [
    { name: "staff 5", stance: { staffTurn: 5 }, isSame: true },
    { name: "staff 10", stance: { staffTurn: 10 }, isSame: true },
    { name: "staff 30", stance: { staffTurn: 30 }, isSame: false },
  ],
  [
    { name: "a lunge", stance: null, isSame: false },
    { name: "an arm up", stance: null, isSame: false },
    { name: "a shield before it", stance: null, isSame: false },
  ],
];
const cell = ({ data, width, height }: RgbaImage, scale: number) => ({
  picture: { data, width, height } as Pixels,
  ...{ scale, feet: Math.round(height * BASELINE) },
});

it.each(
  SHEETS.map((cases) => ({
    cases,
    names: cases.map(({ name }) => name).join(", "),
  })),
)("tells the stance of $names", ({ cases }) => {
  const of = <T>(value: (one: Case) => T | null | undefined) =>
    Object.fromEntries(
      cases.flatMap((one, i) => {
        const found = value(one);
        return found ? [[9 + i, found]] : [];
      }),
    ) as Record<number, T>;
  const { image } = gridSheet({
    stances: of(({ stance }) => stance),
    moved: of(({ moved }) => moved),
  });
  const { frames, actions } = analyzeSheet(image, CUT_SETTINGS);
  const first = cell(frames[0]!, 1);
  const { layout } = findHead(first.picture)!;
  const { frames: lower, sizes } = actions!;
  cases.forEach(({ name, stance, isSame }, i) => {
    const other = cell(lower[i]!, 2 / sizes[i]!);
    const { share, fit } = stanceOf(first, other, layout);
    expect([name, share >= SAME_STANCE]).toEqual([name, isSame]);
    // What was drawn larger is laid back to the size of the first.
    const left = stance?.size === undefined ? 1 : fit.size * stance.size;
    expect(Math.abs(left - 1)).toBeLessThan(0.015);
  });
});
