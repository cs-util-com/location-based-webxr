/**
 * Why these tests matter: a flat picture has to tell which way the figure
 * looks, nods and leans, from every side, without ever folding over itself
 * or sliding over the floor.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createFigureWarp, type FigureWarp } from "./figure-warp";
import { LOUDEST, SILENT, type Talk } from "./talk-motion";

const SIZE_M = 1.7;
const LAYOUT = { crownTop: 0.03, neck: 0.33 };
const NECK_Y = SIZE_M * (1 - LAYOUT.neck);
const HALF_M = 0.3;
const COLUMNS = 9;
const ROWS = 18;
const POINTS = Array.from({ length: ROWS * COLUMNS }, (_, i) => ({
  x: ((i % COLUMNS) / (COLUMNS - 1) - 0.5) * 2 * HALF_M,
  y: (Math.floor(i / COLUMNS) / (ROWS - 1)) * SIZE_M,
}));

type Channels = Parameters<FigureWarp>[0];
/** At rest, looking at a viewer who stands on the figure's +z side. */
const REST: Channels = {
  bodyYaw: Math.PI,
  bodyPitch: 0,
  bodyRoll: 0,
  headYaw: Math.PI,
  headPitch: 0,
  headRoll: 0,
  neckYaw: 0,
  bob: 0,
  lift: 0,
  headLag: 0,
};

const warp = (): FigureWarp =>
  createFigureWarp({
    sizeM: SIZE_M,
    layout: LAYOUT,
    points: POINTS,
    outlineAt: () => ({ mid: 0, half: HALF_M }),
  });
function bent(
  change: Partial<Channels>,
  {
    toViewer = 0,
    by = warp(),
    talk,
  }: { toViewer?: number; by?: FigureWarp; talk?: Talk } = {},
): { points: { x: number; y: number }[]; isAway: boolean } {
  const points: { x: number; y: number }[] = [];
  const set = (i: number, x: number, y: number): void => {
    points[i] = { x, y };
  };
  const { isAway } = by({ ...REST, ...change }, toViewer, set, talk);
  return { points, isAway };
}
const row = (n: number) => n * COLUMNS;
const MIDDLE = (COLUMNS - 1) / 2;
/** The face's middle, and the middle of the lower edge. */
const FACE = row(ROWS - 4) + MIDDLE;
const FEET = MIDDLE;

describe("a figure that looks at the viewer", () => {
  it.each([0, 1, -2.5])("is the picture itself, seen from %d", (toViewer) => {
    const yaw = toViewer + Math.PI;
    const { points, isAway } = bent(
      { bodyYaw: yaw, headYaw: yaw },
      { toViewer },
    );
    expect(isAway).toBe(false);
    points.forEach(({ x, y }, i) => {
      expect(x).toBeCloseTo(POINTS[i]!.x, 9);
      expect(y).toBeCloseTo(POINTS[i]!.y, 9);
    });
  });
});

describe("a figure that looks elsewhere", () => {
  it.each([
    ["the picture's right", 1],
    ["the picture's left", -1],
  ])("slides its face to %s", (_, sign) => {
    const { points } = bent({ headYaw: Math.PI + sign * 0.8 });
    expect(Math.sign(points[FACE]!.x)).toBe(sign);
    expect(Math.abs(points[FACE]!.x)).toBeGreaterThan(0.05);
  });

  it("shows its back once it looks away, and does not flicker there", () => {
    // Why this test matters: a head that trembles at the border would show
    // its face and its back in turn.
    const by = warp();
    const isAwayAt = (deg: number) =>
      bent({ headYaw: Math.PI + (deg * Math.PI) / 180 }, { by }).isAway;
    expect([90, 105, 115, 105, 97, 90].map(isAwayAt)).toEqual([
      false,
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe("a figure that nods and leans", () => {
  it("lowers its face when it nods, and stays on its feet", () => {
    const { points } = bent({ headPitch: -0.5 });
    expect(points[FACE]!.y).toBeLessThan(POINTS[FACE]!.y - 0.05);
    expect(points[FEET]).toEqual({ x: 0, y: 0 });
  });

  // Why this test matters: a phone that is held level trembles about it, and
  // each time the face jumped by up to two centimetres.
  it.each([0.2, 0.5, -0.5])(
    "does not jump where a head leaning by %d passes through level",
    (headRoll) => {
      for (const turn of [0.6, Math.PI / 2, -Math.PI / 2, 2.8]) {
        const at = (headPitch: number) =>
          bent({ headPitch, headRoll, headYaw: Math.PI + turn }).points;
        const above = at(1e-6);
        at(-1e-6).forEach(({ x, y }, i) => {
          expect(Math.abs(x - above[i]!.x)).toBeLessThan(1e-4);
          expect(Math.abs(y - above[i]!.y)).toBeLessThan(1e-4);
        });
      }
    },
  );

  // Why this test matters: a face that got longer as it looked up was the
  // first thing to be seen, from 25 degrees on. The features have to rise,
  // the head has to get shorter as when it looks down, and no row of it may
  // pass the one above.
  it.each([10, 25, 35])("raises its face and gets no longer at %d", (deg) => {
    const { points } = bent({ headPitch: (deg * Math.PI) / 180 });
    const top = points[row(ROWS - 1) + MIDDLE]!.y;
    expect(top).toBeLessThan(SIZE_M);
    expect(top).toBeGreaterThan(SIZE_M - 0.2 * (SIZE_M - NECK_Y));
    const placeOf = (y: number, high: number) => (y - NECK_Y) / (high - NECK_Y);
    expect(placeOf(points[FACE]!.y, top)).toBeGreaterThan(
      placeOf(POINTS[FACE]!.y, SIZE_M) + 0.03,
    );
    for (let r = 1; r < ROWS; r++) {
      expect(points[row(r) + MIDDLE]!.y).toBeGreaterThan(
        points[row(r - 1) + MIDDLE]!.y,
      );
    }
  });

  it("tilts its head about the neck", () => {
    const { points } = bent({ headRoll: 0.4 });
    const top = points[row(ROWS - 1) + MIDDLE]!;
    expect(Math.abs(top.x)).toBeCloseTo((SIZE_M - NECK_Y) * Math.sin(0.4), 2);
    expect(points[row(3)]!.x).toBeCloseTo(POINTS[row(3)]!.x, 9);
  });

  it("gets taller and narrower as it rises", () => {
    const { points } = bent({ bob: 0.05 });
    const corner = points.at(-1)!;
    expect(corner.y).toBeCloseTo(SIZE_M + 0.05, 6);
    expect(corner.x).toBeLessThan(HALF_M);
  });
});

// Why these tests matter: a figure without mouths speaks by its head alone.
// What stretches has to be the head and not the figure, or it grows and
// shrinks as it speaks and leaves the floor.
describe("a figure that speaks without a mouth", () => {
  it("stretches its head and stays on its feet", () => {
    const { points } = bent({}, { talk: { ...SILENT, stretch: 0.1 } });
    const top = points[row(ROWS - 1) + MIDDLE]!.y;
    expect(top - NECK_Y).toBeCloseTo(1.1 * (SIZE_M - NECK_Y), 6);
    for (const i of [FEET, row(3), row(6) + 2]) {
      expect(points[i]).toEqual(bent({}).points[i]);
    }
  });

  it("leans its head to both sides about the neck", () => {
    const topOf = (lean: number) =>
      bent({}, { talk: { ...SILENT, lean } }).points[row(ROWS - 1) + MIDDLE]!.x;
    expect(Math.abs(topOf(0.05))).toBeGreaterThan(0.02);
    expect(topOf(-0.05)).toBeCloseTo(-topOf(0.05), 9);
  });

  it("is as it is without a voice while it is silent", () => {
    const pose = { headPitch: 0.3, bodyRoll: 0.1, headYaw: 1 };
    expect(bent(pose, { talk: SILENT })).toEqual(bent(pose));
  });
});

describe("every pose", () => {
  const turn = fc.double({ min: -7, max: 7, noNaN: true });
  const small = (most: number) =>
    fc.double({ min: -most, max: most, noNaN: true });

  it("keeps the picture's columns in order: it never folds", () => {
    fc.assert(
      fc.property(turn, turn, fc.boolean(), (headYaw, bodyYaw, isLoud) => {
        const { points, isAway } = bent(
          { headYaw, bodyYaw },
          { talk: isLoud ? LOUDEST : SILENT },
        );
        const sign = isAway ? -1 : 1;
        for (let r = 0; r < ROWS; r++) {
          for (let c = 1; c < COLUMNS; c++) {
            const step = points[row(r) + c]!.x - points[row(r) + c - 1]!.x;
            expect(sign * step).toBeGreaterThan(0);
          }
        }
      }),
    );
  });

  it("keeps the middle of the feet where it stands", () => {
    fc.assert(
      fc.property(
        fc.record({
          headYaw: turn,
          bodyYaw: turn,
          headPitch: small(1.5),
          headRoll: small(1.5),
          bodyPitch: small(0.5),
          bodyRoll: small(0.5),
          bob: small(0.1),
          headLag: small(0.07),
        }),
        turn,
        (change, toViewer) => {
          const { points } = bent(change, { toViewer });
          // The robe's hem may slide within its outline, never the figure.
          expect(Math.abs(points[FEET]!.x)).toBeLessThan(0.21 * HALF_M);
          expect(points[FEET]!.y).toBeCloseTo(0, 1);
          for (const { x, y } of points) {
            expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          }
        },
      ),
    );
  });
});
