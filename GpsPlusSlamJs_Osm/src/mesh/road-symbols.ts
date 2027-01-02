/**
 * The flat signs painted on a lane: turn arrows, the bicycle and BUS.
 *
 * Each is a list of convex shapes in metres, along the way of travel and left
 * of the lane's middle, from where a driver meets it first. STRETCHED ALONG
 * THE ROAD as the real ones are, because they are read at a low angle.
 *
 * @see road-symbols.ts.md
 */

import type { Spot } from "./road-brush.js";

/** A sign, and how long it is, metres. */
export interface RoadSymbol {
  readonly shapes: readonly (readonly Spot[])[];
  readonly lengthM: number;
}

/** A line of `width` from one spot to another. */
function bar([s0, t0]: Spot, [s1, t1]: Spot, width: number): Spot[] {
  const length = Math.hypot(s1 - s0, t1 - t0);
  const [u, v] = [
    ((t0 - t1) / length) * (width / 2),
    ((s1 - s0) / length) * (width / 2),
  ];
  return [
    [s0 - u, t0 - v],
    [s1 - u, t1 - v],
    [s1 + u, t1 + v],
    [s0 + u, t0 + v],
  ];
}

const STEM_M = 0.16;
/** An arrow's length, metres. */
const ARROW_M = 4.4;

/** The stem is drawn once, whatever the arrow points at. */
const THROUGH: readonly (readonly Spot[])[] = [
  bar([2.2, 0], [3.1, 0], STEM_M),
  [
    [3, 0.32],
    [3, -0.32],
    [ARROW_M, 0],
  ],
];

/** A branch to one side: `side` 1 to the left, -1 to the right. */
const turned = (side: 1 | -1): readonly (readonly Spot[])[] => [
  bar([2.1, 0.02 * side], [2.75, 0.48 * side], STEM_M * 1.5),
  [
    [2.3, 0.44 * side],
    [3.5, 0.44 * side],
    [2.95, 1 * side],
  ],
];

/** Half off the straight way: an arrow head that leans. */
const slight = (side: 1 | -1): readonly (readonly Spot[])[] => [
  bar([2.1, 0], [3.1, 0.38 * side], STEM_M),
  [
    [2.95, 0.68 * side],
    [3.25, 0.1 * side],
    [4.1, 0.72 * side],
  ],
];

/** Back the way one came. */
const BACK: readonly (readonly Spot[])[] = [
  bar([2.1, 0], [2.1, 0.6], STEM_M * 2),
  bar([2.2, 0.6], [1.4, 0.6], STEM_M),
  [
    [1.5, 0.9],
    [1.5, 0.3],
    [0.5, 0.6],
  ],
];

const BRANCHES: ReadonlyMap<string, readonly (readonly Spot[])[]> = new Map([
  ["through", THROUGH],
  ["left", turned(1)],
  ["sharp_left", turned(1)],
  ["slight_left", slight(1)],
  ["right", turned(-1)],
  ["sharp_right", turned(-1)],
  ["slight_right", slight(-1)],
  ["reverse", BACK],
]);

/** The arrow for what a lane allows; undefined where it asks for none. */
export function laneArrow(turns: readonly string[]): RoadSymbol | undefined {
  const branches = [...new Set(turns)].flatMap((t) => BRANCHES.get(t) ?? []);
  if (branches.length === 0) return undefined;
  return {
    lengthM: ARROW_M,
    shapes: [bar([0, 0], [2.25, 0], STEM_M), ...branches],
  };
}

const WHEEL_M = 0.3;
const WHEEL_SIDES = 8;
const TUBE_M = 0.07;

/** A wheel: a ring, its corners `WHEEL_SIDES` round the middle. */
const wheel = ([s, t]: Spot): Spot[][] =>
  Array.from({ length: WHEEL_SIDES }, (_, k) => {
    const at = (i: number, r: number): Spot => {
      const a = (i / WHEEL_SIDES) * 2 * Math.PI;
      return [s + Math.cos(a) * r * 1.5, t + Math.sin(a) * r];
    };
    return [
      at(k, WHEEL_M - TUBE_M),
      at(k, WHEEL_M),
      at(k + 1, WHEEL_M),
      at(k + 1, WHEEL_M - TUBE_M),
    ];
  });

/** A bicycle as it is painted: seen from its side, its wheels side by side. */
export const BICYCLE: RoadSymbol = {
  lengthM: 1.7,
  shapes: [
    ...wheel([0.45, 0.36]),
    ...wheel([0.45, -0.36]),
    bar([0.45, 0.36], [1.1, 0.16], TUBE_M),
    bar([0.45, 0.36], [0.5, 0.02], TUBE_M),
    bar([0.5, 0.02], [1.2, 0.2], TUBE_M),
    bar([0.5, 0.02], [1.15, -0.24], TUBE_M),
    bar([1.1, 0.16], [1.1, -0.24], TUBE_M * 1.5),
    bar([0.45, -0.36], [1.5, -0.2], TUBE_M),
    bar([1.25, 0.32], [1.25, 0.08], TUBE_M * 2),
    bar([1.5, -0.2], [1.5, -0.42], TUBE_M * 2),
  ],
};

const LETTER_M = 1.9;
const LETTER_WIDTH_M = 0.5;
const STROKE_M = 0.12;

/** Strokes in a field one wide and one high: to the right and up. */
type Stroke = readonly [x0: number, y0: number, x1: number, y1: number];
const LETTERS: readonly (readonly Stroke[])[] = [
  [
    [0, 0, 0, 1],
    [0, 1, 0.8, 1],
    [0, 0.52, 0.9, 0.52],
    [0, 0, 0.9, 0],
    [0.85, 0.52, 0.85, 1],
    [1, 0, 1, 0.52],
  ],
  [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 0, 1, 0],
  ],
  [
    [0, 1, 1, 1],
    [0, 0.52, 0, 1],
    [0, 0.52, 1, 0.52],
    [1, 0, 1, 0.52],
    [0, 0, 1, 0],
  ],
];

/** BUS, read by who drives towards it. */
export const BUS: RoadSymbol = {
  lengthM: LETTER_M,
  shapes: LETTERS.flatMap((strokes, letter) =>
    strokes.map(([x0, y0, x1, y1]): Spot[] => {
      const left = 0.97 - letter * 0.72;
      const isFlat = y0 === y1;
      // A STROKE ACROSS THE ROAD looks thin from a car: it is painted wider.
      const [half, tall] = isFlat
        ? [STROKE_M / 2, STROKE_M]
        : [STROKE_M / 2, 0];
      const [bottom, top] = [
        y0 * (LETTER_M - 2 * tall) + tall,
        y1 * (LETTER_M - 2 * tall) + tall,
      ];
      const [from, to] = [
        left - x0 * LETTER_WIDTH_M + half,
        left - x1 * LETTER_WIDTH_M - half,
      ];
      return [
        [bottom - tall, from],
        [bottom - tall, to],
        [top + tall, to],
        [top + tall, from],
      ];
    }),
  ),
};
