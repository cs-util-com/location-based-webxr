/**
 * Why these tests matter: a person knows from every photo app what two
 * fingers do. A play that slips away under them, or creeps when nobody
 * touches it, cannot be aimed at.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  clampView,
  glide,
  limitsOf,
  MOST_S,
  nearS,
  pinch,
  showBoth,
  ticks,
  wholeView,
  windowView,
  type Room,
  type View,
} from "./strip-view";

const LANES: Room = { totalS: 42, wide: 300 };
const anyRoom = fc.record({
  totalS: fc.integer({ min: 1, max: 3600 }),
  wide: fc.integer({ min: 100, max: 900 }),
});
const part = fc.double({ min: 0, max: 1, noNaN: true });
/** A view that can really be reached in `room`. */
const viewIn = (room: Room, zoom: number, place: number): View => {
  const { least, most } = limitsOf(room);
  const perS = least * (most / least) ** zoom;
  return clampView({ perS, start: place * room.totalS }, room);
};
const timeAt = (view: View, x: number) => view.start + x / view.perS;

describe("two fingers", () => {
  // Why: what is under the fingers stays under them, also while both wander.
  it("keep the time between them, wherever no end is reached", () => {
    let reached = 0;
    fc.assert(
      fc.property(
        ...[anyRoom, part, part, part, part],
        fc.double({ min: 0.3, max: 5, noNaN: true }),
        (room, zoom, place, a, b, factor) => {
          const view = viewIn(room, zoom, place);
          const [x0, x1] = [a * room.wide, b * room.wide];
          const { least, most } = limitsOf(room);
          const perS = Math.min(most, Math.max(least, view.perS * factor));
          const start = timeAt(view, x0) - x1 / perS;
          const isFree =
            Math.abs(clampView({ start, perS }, room).start - start) < 1e-9;
          const apart = 100 * factor;
          const after = pinch(
            view,
            { x: x0, apart: 100 },
            { x: x1, apart },
            room,
          );
          expect(after.perS).toBeCloseTo(perS, 6);
          if (!isFree) return;
          reached += 1;
          expect(timeAt(after, x1)).toBeCloseTo(timeAt(view, x0), 5);
        },
      ),
    );
    expect(reached).toBeGreaterThan(5);
  });

  // Why: at the largest size the lanes must not slide away under fingers that
  // only try to zoom further.
  it("keep it also when the size has reached its limit", () => {
    const view = { start: 20, perS: 140 };
    const after = pinch(
      view,
      { x: 90, apart: 100 },
      { x: 90, apart: 400 },
      LANES,
    );
    expect(after.perS).toBe(150);
    expect(timeAt(after, 90)).toBeCloseTo(timeAt(view, 90), 9);
  });

  // Why: two fingers on one spot must not divide by zero.
  it("give a view with numbers in it, however near they are", () => {
    const view = { start: 1, perS: 30 };
    const after = pinch(view, { x: 50, apart: 0 }, { x: 60, apart: 0 }, LANES);
    expect(Number.isFinite(after.start) && Number.isFinite(after.perS)).toBe(
      true,
    );
  });
});

describe("how far one can go", () => {
  it("is from everything in sight to 2 s across", () => {
    fc.assert(
      fc.property(anyRoom, (room) => {
        const { least, most } = limitsOf(room);
        expect(room.wide / most).toBeCloseTo(MOST_S, 9);
        expect(least).toBeLessThanOrEqual(most);
        const view = wholeView(room);
        expect(clampView(view, room)).toEqual(view);
        expect(view.start).toBe(0);
        expect(timeAt(view, room.wide)).toBeGreaterThanOrEqual(
          Math.min(room.totalS, MOST_S) - 1e-6,
        );
      }),
    );
  });

  // Why: a view that is moved a little by its own limit creeps in each frame.
  it("changes nothing the second time", () => {
    fc.assert(
      fc.property(anyRoom, part, part, (room, zoom, place) => {
        const view = viewIn(room, zoom, place);
        const again = clampView(view, room);
        expect(again.start).toBeCloseTo(view.start, 9);
        expect(again.perS).toBeCloseTo(view.perS, 9);
      }),
    );
  });
});

describe("the marks of time", () => {
  // Why: numbers that touch each other cannot be read; too few say nothing.
  it("stand 56 px apart or more, and never more than a small phone is wide", () => {
    const perS = fc.double({ min: 0.06, max: 450, noNaN: true });
    fc.assert(
      fc.property(perS, (size) => {
        const { stepS, minorS } = ticks(size);
        expect(stepS * size).toBeGreaterThanOrEqual(56);
        expect(stepS * size).toBeLessThanOrEqual(200);
        const many = stepS / minorS;
        expect(Math.abs(many - Math.round(many))).toBeLessThan(1e-9);
      }),
    );
  });
});

describe("a finger that lets go", () => {
  // Why: how far it slides may not hang on how many pictures a phone draws.
  it("slides the same way in many small steps as in one", () => {
    const speedOf = fc.double({ min: -4000, max: 4000, noNaN: true });
    fc.assert(
      fc.property(speedOf, fc.integer({ min: 1, max: 60 }), (v, n) => {
        let [speed, way] = [v, 0];
        for (let i = 0; i < n; i++) {
          const one = glide(speed, 0.5 / n);
          way += one.way;
          speed = one.speed;
        }
        const once = glide(v, 0.5);
        expect(way).toBeCloseTo(once.way, 6);
        expect(speed).toBeCloseTo(once.speed, 6);
        expect(Math.abs(speed)).toBeLessThanOrEqual(Math.abs(v));
      }),
    );
  });
});

describe("a gap that is heard", () => {
  // Why: the next correction needs the grip where the thumb already is.
  it("always shows its end, and the start of the playing if both fit", () => {
    const wayS = fc.double({ min: 0.5, max: 12, noNaN: true });
    fc.assert(
      fc.property(part, part, part, wayS, (zoom, place, where, way) => {
        const view = viewIn(LANES, zoom, place);
        const to = 1 + where * 40;
        const from = Math.max(0, to - way);
        const after = showBoth(view, from, to, LANES);
        const x = (t: number) => (t - after.start) * after.perS;
        expect(after.perS).toBe(view.perS);
        expect(x(to)).toBeGreaterThanOrEqual(0);
        expect(x(to)).toBeLessThanOrEqual(LANES.wide);
        const isShort = (to - from) * view.perS < 0.7 * LANES.wide;
        expect(!isShort || x(from) >= -1e-6).toBe(true);
      }),
    );
  });

  // Why: lanes that jump although all is there make one lose the place.
  it("moves nothing when both are in sight", () => {
    const view = { start: 10, perS: 30 };
    expect(showBoth(view, 12, 16, LANES)).toBe(view);
  });
});

describe("the window of the overview", () => {
  // Why: the end that nobody pulls has to stay, or it runs from the finger.
  it("keeps the other end, down to 2 s", () => {
    const at = fc.double({ min: 0, max: 42, noNaN: true });
    fc.assert(
      fc.property(at, at, fc.boolean(), (from, to, isLeft) => {
        const view = windowView(from, to, isLeft, LANES);
        const seenS = LANES.wide / view.perS;
        expect(seenS).toBeGreaterThanOrEqual(MOST_S - 1e-9);
        const [stays, wanted] = isLeft
          ? [view.start + seenS, Math.max(MOST_S, to)]
          : [view.start, from];
        expect(stays).toBeCloseTo(wanted, 9);
      }),
    );
  });
});

// Why this test matters: far out nine pixels are half a second. A pull would
// jump over everything between two words.
it("draws a pull to the natural gap over 9 px, and never over 0.12 s", () => {
  expect(nearS({ start: 0, perS: 90 })).toBeCloseTo(0.1, 9);
  expect(nearS({ start: 0, perS: 20 })).toBe(0.12);
});
