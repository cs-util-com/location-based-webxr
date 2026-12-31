import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_SETTINGS,
  CutError,
  type RgbaImage,
  cutBackground,
} from './cut-background.js';

/** Dark figure pixels where `figure` says so, on white. */
function drawn(figure: readonly boolean[], width: number): RgbaImage {
  const data = new Uint8ClampedArray(figure.length * 4);
  figure.forEach((on, i) =>
    data.set(on ? [0, 0, 0, 255] : [255, 255, 255, 255], i * 4)
  );
  return { width, height: figure.length / width, data };
}

/** The plain statement of the rule: two figure pixels belong together when
 *  they are at most one column and one row apart. Merges labels until
 *  nothing changes, so it shares no idea with the filter's walk. */
function piecesOf(figure: readonly boolean[], width: number): number[][] {
  const on = figure.flatMap((f, i) => (f ? [i] : []));
  const label = new Map(on.map((i) => [i, i]));
  const near = (a: number, b: number): boolean =>
    Math.abs((a % width) - (b % width)) <= 1 &&
    Math.abs(Math.floor(a / width) - Math.floor(b / width)) <= 1;
  const pairs = on.flatMap((a) =>
    on.filter((b) => near(a, b)).map((b) => [a, b] as const)
  );
  for (let changed = true; changed;) {
    changed = false;
    for (const [a, b] of pairs) {
      if (label.get(b)! < label.get(a)!) {
        label.set(a, label.get(b)!);
        changed = true;
      }
    }
  }
  const names = [...new Set(label.values())];
  return names.map((name) => on.filter((i) => label.get(i) === name));
}

/** What the cut keeps as figure, or that it refused the picture. */
function outcome(
  img: RgbaImage,
  islandMin: number
): 'refused' | { specks: number; figure: boolean[] } {
  const settings = { ...BACKGROUND_SETTINGS, shadowOn: false, islandMin };
  try {
    const cut = cutBackground(img, settings, [255, 255, 255]);
    return { specks: cut.specks, figure: Array.from(cut.alpha, (a) => a > 0) };
  } catch (err) {
    if (err instanceof CutError) return 'refused';
    throw err;
  }
}

const pictures = fc
  .tuple(fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 9 }))
  .chain(([width, height]) =>
    fc.record({
      width: fc.constant(width),
      figure: fc.array(fc.boolean(), {
        minLength: width * height,
        maxLength: width * height,
      }),
      islandMin: fc.integer({ min: 0, max: 7 }),
    })
  );

describe('the island filter', () => {
  // Why this test matters: a neighbour rule that forgets the diagonals, wraps
  // from one row's end to the next row's start, skips the last row or column,
  // or is off by one at the limit still passes on solid squares far from the
  // edge, and then eats thin parts of a figure or leaves specks in it.
  it('removes exactly the 8-connected pieces below the limit', () => {
    fc.assert(
      fc.property(pictures, ({ width, figure, islandMin }) => {
        // White the border does not reach stays figure (eye whites), so the
        // expectation starts from what the cut keeps without the filter.
        const img = drawn(figure, width);
        const whole = outcome(img, 0);
        fc.pre(whole !== 'refused');
        const pieces = piecesOf(whole.figure, width);
        const small = pieces.filter((p) => p.length < islandMin);
        const gone = new Set(small.flat());
        expect(outcome(img, islandMin)).toEqual(
          small.length === pieces.length
            ? 'refused'
            : {
                specks: small.length,
                figure: whole.figure.map((on, i) => on && !gone.has(i)),
              }
        );
      }),
      { numRuns: 500 }
    );
  });
});
