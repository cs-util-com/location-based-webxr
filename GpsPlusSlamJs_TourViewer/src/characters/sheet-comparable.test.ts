import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { CUT_SETTINGS } from "./cut-settings.js";
import { countError, findFigures, type Figures } from "./sheet-cut.js";

const S = CUT_SETTINGS;
const W = 1000;
const H = 400;
/** A figure: 60 columns wide, 300 rows high. */
const FIGURE = 60;

type Box = readonly [x0: number, y0: number, x1: number, y1: number];

const figure = (x: number, share = 1): Box => [x, 60, x + FIGURE * share, 360];

/** The alpha of a picture in which each box is one solid piece. */
function drawn(boxes: readonly Box[], w = W, h = H): Uint8Array {
  const alpha = new Uint8Array(w * h);
  for (const [x0, y0, x1, y1] of boxes) {
    for (let y = y0; y < y1; y++) {
      alpha.fill(255, y * w + Math.round(x0), y * w + Math.round(x1));
    }
  }
  return alpha;
}

const found = (boxes: readonly Box[]): Figures =>
  findFigures(drawn(boxes), W, H, S);

const starts = (f: Figures): number[] => f.runs.map((r) => r.x0);

/** A part as high as the figure and right beside it, one empty column off,
 *  with `share` of the figure's pixels. */
const beside = (x: number, share: number): Box => figure(x + FIGURE + 1, share);

// Why these tests matter: a shield, a drum or a dog beside a figure is a
// large piece of its own. Where empty columns lie between the poses the
// sheet is good, and to refuse it leaves the author with nothing to do about
// it.
describe("a large part beside a figure", () => {
  for (const share of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.65]) {
    it(`belongs to the figure at ${share} of its pixels`, () => {
      const f = found([
        figure(50),
        beside(50, share),
        figure(300),
        figure(550),
        figure(800),
      ]);
      expect(starts(f)).toEqual([50, 300, 550, 800]);
      expect(f.owner).toBeUndefined();
      expect(f.runs[0]!.mass).toBeGreaterThan(f.runs[1]!.mass);
    });
  }

  it("belongs to the figure in every pose that has one", () => {
    const xs = [50, 300, 550, 800];
    const f = found(xs.flatMap((x) => [figure(x), beside(x, 0.9)]));
    expect(starts(f)).toEqual(xs);
  });

  // Why: from here on it is as heavy as a figure, and five figures must not
  // pass as four.
  it("counts as a pose of its own when it is as heavy as a figure", () => {
    const f = found([
      ...[figure(50), beside(50, 0.9)],
      ...[figure(300), figure(550), figure(800)],
    ]);
    expect(f.runs).toHaveLength(5);
  });

  it("makes no pose too heavy that it is one piece with", () => {
    const f = found([
      [50, 60, 50 + FIGURE * 2, 360],
      ...[figure(300), figure(550), figure(800)],
    ]);
    expect(starts(f)).toEqual([50, 300, 550, 800]);
  });

  // Why: a light belt or stripe that went with the background can also run
  // down a figure.
  it("may be the other half of the figure", () => {
    const halves = [figure(50, 0.5), figure(50 + FIGURE / 2 + 1, 0.5)];
    const f = found([...halves, figure(300), figure(550), figure(800)]);
    expect(starts(f)).toEqual([50, 300, 550, 800]);
  });
});

// Why these tests matter: with a loose drawing the count can come to four
// although a pose is missing or two are one. A character made of that would
// show a drawing instead of a pose.
describe("a drawing that makes the count four", () => {
  const drawing = (x: number, share: number): Box => figure(x, share);

  for (const share of [0.2, 0.4, 0.6]) {
    it(`does not stand in for a pose at ${share} of a figure`, () => {
      const three = [figure(50), figure(300), figure(550)];
      expect(found([...three, drawing(800, share)]).runs).not.toHaveLength(4);
      // Its columns can also lie in those of a figure.
      const above: Box = [560, 5, 560 + 250 * share, 50];
      const wide: Box = [610, 90, 610 + FIGURE * share, 360];
      expect(found([...three, [540, 60, 640, 80], wide]).runs).not.toHaveLength(
        4,
      );
      expect(found([...three, above]).runs).not.toHaveLength(4);
    });

    it(`does not hide a pair at ${share} of a figure`, () => {
      const rest = [figure(300), figure(550), drawing(800, share)];
      const apart = found([figure(50), figure(50 + FIGURE + 1), ...rest]);
      expect(apart.runs).not.toHaveLength(4);
      const joined = found([[50, 60, 50 + 2 * FIGURE, 360], ...rest]);
      expect(joined.runs).not.toHaveLength(4);
    });
  }

  it("does not turn one figure and three small drawings into four", () => {
    const small = [300, 550, 800].map((x) => drawing(x, 0.3));
    expect(found([figure(50), ...small]).runs).not.toHaveLength(4);
  });

  it("does not hide a pair whose figures are lighter than the others", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0.85, max: 1.15, noNaN: true }), {
          minLength: 5,
          maxLength: 5,
        }),
        (shares) => {
          const [a, b, ...rest] = shares as [number, number, ...number[]];
          const f = found([
            figure(50, a),
            figure(50 + Math.round(FIGURE * a) + 1, b),
            ...rest.map((share, i) => figure(300 + 250 * i, share)),
          ]);
          expect(f.runs).not.toHaveLength(4);
        },
      ),
      { numRuns: 40 },
    );
  });
});

// Why these tests matter: a halftone or a stippled background with real
// transparency has a piece for every dot. The page must say that it found no
// four poses, not stand still over it. There is no time in them: comparing
// each dot with each other one does not end within a test.
describe("a picture of hundreds of thousands of dots", () => {
  const SIDE = 2048;

  it("is refused when the dots are all alike", () => {
    const alpha = new Uint8Array(SIDE * SIDE);
    for (let y = 0; y < SIDE; y += 3) {
      for (let x = 0; x < SIDE; x += 3) {
        alpha[y * SIDE + x] = 255;
      }
    }
    const f = findFigures(alpha, SIDE, SIDE, S);
    expect(countError(f, SIDE, SIDE).message).toBe(
      "Found only 1 pose instead of 4",
    );
  });

  it("is refused when a tenth of it is dots", () => {
    const alpha = new Uint8Array(SIDE * SIDE);
    let seed = 7;
    for (let i = 0; i < alpha.length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      alpha[i] = seed / 2 ** 32 < 0.1 ? 255 : 0;
    }
    const f = findFigures(alpha, SIDE, SIDE, S);
    expect(countError(f, SIDE, SIDE).message).toBe(
      "Found only 1 pose instead of 4",
    );
  });

  it("is cut when the dots are four figures with empty columns", () => {
    const alpha = drawn(
      [0, 1, 2, 3].map((i) => [i * 512, 100, i * 512 + 400, 1900]),
      SIDE,
      SIDE,
    );
    for (let i = 0; i < alpha.length; i++) {
      if (i % 2 === 1 || (i >> 11) % 2 === 1) {
        alpha[i] = 0;
      }
    }
    const f = findFigures(alpha, SIDE, SIDE, S);
    expect(starts(f)).toEqual([0, 512, 1024, 1536]);
  });
});
