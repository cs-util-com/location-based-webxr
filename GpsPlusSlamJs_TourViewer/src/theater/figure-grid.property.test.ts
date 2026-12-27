/**
 * Why these tests matter: a torch beside the head has to stay as it is while
 * the head turns, and head and shoulder have to stay whole next to it. Only
 * cut, grid and warp together show that.
 */
import fc from "fast-check";
import { MathUtils } from "three";
import { describe, expect, it } from "vitest";
import {
  torchBearer,
  type RaisedArm,
} from "../checks/character-try-out/test-pictures";
import { createFigureGrid } from "./figure-grid";
import { outlineOf, type OutlineRow } from "./figure-picture";
import { createFigureWarp, type FigureWarp } from "./figure-warp";
import { headCutOf } from "./head-cut";

const SIZE_M = 1.7;
type Channels = Parameters<FigureWarp>[0];
type Point = readonly [x: number, y: number];
const { degToRad } = MathUtils;

/** The grid of `arm`, as the figure makes it, and its warp. */
function bearer(arm: RaisedArm) {
  const { picture, layout, head, arm: raised } = torchBearer(arm);
  const cut = headCutOf([picture], layout)!;
  const perPx = SIZE_M / picture.height;
  const { plane, shares } = createFigureGrid(
    {
      ...{ width: picture.width * perPx, height: SIZE_M, bottom: 0 },
      ...{ columns: 24, rows: 40 },
    },
    cut,
    { width: picture.width, height: picture.height, metresPerPx: perPx },
  );
  const at = plane.getAttribute("position");
  const points = Array.from({ length: at.count }, (_, i) => ({
    x: at.getX(i),
    y: at.getY(i),
  }));
  const metres =
    (outline: (y: number) => OutlineRow) =>
    (y: number): OutlineRow => {
      const { mid, half } = outline(picture.height - y / perPx);
      return { mid: mid * perPx, half: half * perPx };
    };
  const warp = createFigureWarp({
    ...{ sizeM: SIZE_M, layout, points, shares },
    outlineAt: metres(outlineOf(picture)),
    headOutlineAt: metres(cut.outline),
  });
  const bend = (channels: Channels) => {
    const bent: Point[] = [];
    const { isAway } = warp(channels, 0, (i, x, y) => void (bent[i] = [x, y]));
    return { bent, isAway };
  };
  const toPx = ({ x, y }: { x: number; y: number }): Point => [
    x / perPx + picture.width / 2,
    picture.height - y / perPx,
  ];
  const isSolid = (x: number, y: number): boolean =>
    picture.data[(Math.floor(y) * picture.width + Math.floor(x)) * 4 + 3]! >
    127;
  const index = [...plane.getIndex()!.array];
  const triangles = Array.from(
    { length: index.length / 3 },
    (_, k) => index.slice(3 * k, 3 * k + 3) as [number, number, number],
  );
  /** Those of which at least a quarter is seen. Beside the neck, between the
   *  head that goes down and the shoulder that stays, the empty ones do turn
   *  over, with a sliver of the neck's edge in them. */
  const seen = triangles.filter((corners) => {
    const [a, b, c] = corners.map((i) => toPx(points[i]!)) as [
      Point,
      Point,
      Point,
    ];
    let [all, solid] = [0, 0];
    for (let u = 0.05; u < 1; u += 0.15) {
      for (let v = 0.05; u + v < 1; v += 0.15) {
        const x = a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]);
        const y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
        all += 1;
        if (isSolid(x, y)) solid += 1;
      }
    }
    return solid >= all / 4;
  });
  return { bend, points, shares, seen, toPx, head, raised, layout, picture };
}

const REST: Channels = {
  ...{ bodyYaw: Math.PI, bodyPitch: 0, bodyRoll: 0 },
  ...{ headYaw: Math.PI, headPitch: 0, headRoll: 0 },
  ...{ neckYaw: 0, bob: 0, lift: 0, headLag: 0 },
};
/** As the head moves a figure: the body takes a third of its tilts. */
const posed = (yaw: number, pitch: number, roll: number, bodyYaw: number) => ({
  ...REST,
  ...{ headYaw: Math.PI + degToRad(yaw), headPitch: degToRad(pitch) },
  ...{ headRoll: degToRad(roll), bodyYaw: Math.PI + degToRad(bodyYaw) },
  ...{ bodyPitch: degToRad(pitch) / 3, bodyRoll: degToRad(roll) / 3 },
});

/** How far the figure bends without a fold. Looking down by more than 30
 *  degrees folds the chin over the neck, with and without a raised arm; and
 *  a head turned by more than 50 degrees against the body, which follows it
 *  within a second, folds the shoulder close to the arm. */
const DOWN = 30;
const TWIST = 50;

const FIGURES = ([1, -1] as const).flatMap((side) =>
  [
    { headPart: 0.15, gap: 0.03, over: 0.06 },
    { headPart: 0.15, gap: 0.015, over: -0.05 },
    { headPart: 0.4, gap: 0.03, over: 0.02 },
    { headPart: 0.2, gap: 0.12, over: 0.12 },
    { headPart: 0.15, gap: 0.03, over: 0.06, brim: 0.03 },
  ].map((one) => ({ side, ...one })),
);
const BEARERS = FIGURES.map(bearer);
const anyFigure = fc.nat({ max: FIGURES.length - 1 });
const within = (most: number) =>
  fc.double({ min: -most, max: most, noNaN: true });

describe("a figure with a raised arm", () => {
  it("is the picture itself while it looks at the viewer", () => {
    fc.assert(
      fc.property(anyFigure, (which) => {
        const { bend, points } = BEARERS[which]!;
        bend(REST).bent.forEach(([x, y], i) => {
          expect(x).toBeCloseTo(points[i]!.x, 6);
          expect(y).toBeCloseTo(points[i]!.y, 6);
        });
      }),
    );
  });

  it("moves nothing beside the head when only the head moves", () => {
    fc.assert(
      fc.property(
        ...[anyFigure, within(75), within(35), within(30), within(75)],
        (which, yaw, pitch, roll, bodyYaw) => {
          const figure = BEARERS[which]!;
          const pose = posed(yaw, pitch, roll, bodyYaw);
          const { bent } = figure.bend(pose);
          const still = figure.bend({
            ...pose,
            ...{ headYaw: pose.bodyYaw, headPitch: 0, headRoll: 0 },
          }).bent;
          let count = 0;
          figure.points.forEach((point, i) => {
            const [x, y] = figure.toPx(point);
            if (y > figure.layout.neck * figure.picture.height) return;
            if (!figure.raised(x, y) || figure.head(x, y)) return;
            // On the line itself the head has a point as well.
            if (figure.shares[i] === 1) return;
            count += 1;
            expect(bent[i]![0]).toBeCloseTo(still[i]![0], 9);
            expect(bent[i]![1]).toBeCloseTo(still[i]![1], 9);
          });
          expect(count).toBeGreaterThan(2);
        },
      ),
    );
  });

  // Why this test matters: a torch that slid within its own outline, as a
  // face does, had a crooked flame as soon as the body turned.
  it("keeps the arm straight when the body turns", () => {
    fc.assert(
      fc.property(anyFigure, within(75), (which, yaw) => {
        const { bend, points, toPx, raised, head, shares, layout, picture } =
          BEARERS[which]!;
        const { bent } = bend(posed(yaw, 0, 0, yaw));
        const side = Math.sin(degToRad(yaw));
        points.forEach((point, i) => {
          const [x, y] = toPx(point);
          if (y > layout.neck * picture.height || shares[i] === 1) return;
          if (!raised(x, y) || head(x, y)) return;
          // Narrower and leaning as a whole: a straight map of its place.
          const straight =
            point.x * (1 - 0.24 * Math.abs(side)) + 0.035 * side * point.y;
          expect(bent[i]![0]).toBeCloseTo(straight, 6);
        });
      }),
    );
  });

  // Why the named poses: a nod and a lean at once once folded a large chin, a
  // hat and a shoulder, and random poses found that in one run out of four.
  it("never folds what is seen of it", () => {
    fc.assert(
      fc.property(
        ...[
          anyFigure,
          within(75),
          fc.double({ min: -DOWN, max: 35, noNaN: true }),
          within(30),
          within(TWIST),
        ],
        (which, yaw, pitch, roll, twist) => {
          const { bend, seen } = BEARERS[which]!;
          const { bent, isAway } = bend(posed(yaw, pitch, roll, yaw + twist));
          expect(isAway).toBe(false);
          for (const [a, b, c] of seen) {
            const [p, q, r] = [bent[a]!, bent[b]!, bent[c]!];
            const area =
              (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
            expect(area).toBeGreaterThan(0);
          }
        },
      ),
      {
        numRuns: 300,
        examples: [
          [2, 50, -30, -30, 50],
          [7, 50, -30, -30, 50],
          [3, -62.5, 35, 30, -37.5],
          [9, -50, 35, -30, 50],
        ],
      },
    );
  });
});
