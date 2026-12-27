import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { clampView, glide, limitsOf, MOST_S, pinch, showBoth, ticks, wholeView } from "./view.js";

const LANES = { totalS: 42, wide: 300, isPinned: false };
const anyRoom = fc.record({ totalS: fc.integer({ min: 5, max: 600 }), wide: fc.integer({ min: 200, max: 900 }), isPinned: fc.boolean() });
const part = fc.double({ min: 0, max: 1, noNaN: true });
/** A view that can really be reached in `room`. */
const viewIn = (room, zoom, place) => {
  const { least, most } = limitsOf(room);
  const perS = least * (most / least) ** zoom;
  return clampView({ perS, start: -room.wide / perS + place * (room.totalS + (2 * room.wide) / perS) }, room);
};
const timeAt = (view, x) => view.start + x / view.perS;

describe("two fingers", () => {
  // What a person knows from every photo and video app: what is under the
  // fingers stays under them, also while both wander.
  it("keep the moment between them between them, wherever no end is reached", () => {
    fc.assert(
      fc.property(anyRoom, part, part, part, part, fc.double({ min: 0.3, max: 5, noNaN: true }), (room, zoom, place, a, b, factor) => {
        const view = viewIn(room, zoom, place);
        const [x0, x1] = [a * room.wide, b * room.wide];
        const after = pinch(view, { x: x0, apart: 100 }, { x: x1, apart: 100 * factor });
        expect(timeAt(after, x1)).toBeCloseTo(timeAt(view, x0), 6);
        expect(after.perS).toBeCloseTo(view.perS * factor, 6);
        const allowed = clampView(after, room);
        fc.pre(Math.abs(allowed.start - after.start) < 1e-6 && Math.abs(allowed.perS - after.perS) < 1e-6);
        const inRoom = pinch(view, { x: x0, apart: 100 }, { x: x1, apart: 100 * factor }, room);
        expect(timeAt(inRoom, x1)).toBeCloseTo(timeAt(view, x0), 5);
      }),
    );
  });

  // At the largest size the lanes must not slide away under fingers that
  // only try to zoom further.
  it("keep that moment also when the size has reached its limit", () => {
    const view = { start: 20, perS: 140 };
    const after = pinch(view, { x: 90, apart: 100 }, { x: 90, apart: 400 }, LANES);
    expect(after.perS).toBe(150);
    expect(timeAt(after, 90)).toBeCloseTo(timeAt(view, 90), 9);
  });

  // Two fingers on one spot must not divide by zero.
  it("give a view with numbers in it, however near they are", () => {
    const after = pinch({ start: 1, perS: 30 }, { x: 50, apart: 0 }, { x: 60, apart: 0 }, LANES);
    expect(Number.isFinite(after.start) && Number.isFinite(after.perS)).toBe(true);
  });
});

describe("how far one can go", () => {
  // From the whole play to 2 s across, on every width.
  it("goes from everything in sight to 2 s across", () => {
    fc.assert(
      fc.property(anyRoom, part, (room, place) => {
        const { least, most } = limitsOf(room);
        expect(room.wide / most).toBeCloseTo(MOST_S, 9);
        const start = room.isPinned ? place * room.totalS - room.wide / 2 / least : 0;
        const view = clampView({ perS: least, start }, room);
        expect(view.start).toBeLessThanOrEqual(1e-6);
        expect(timeAt(view, room.wide)).toBeGreaterThanOrEqual(room.totalS - 1e-6);
      }),
    );
  });

  // A view that is moved a little by its own limit would creep in each frame.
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

  // The head stands in the middle: every moment has to come under it.
  it("lets the first and the last moment come to the middle where the head stands still", () => {
    const room = { ...LANES, isPinned: true };
    expect(timeAt(clampView({ start: -99, perS: 30 }, room), 150)).toBeCloseTo(0, 9);
    expect(timeAt(clampView({ start: 99, perS: 30 }, room), 150)).toBeCloseTo(42, 9);
  });

  // "Whole play" may not lose the moment that the head is at.
  it("shows the whole play around the moment under a still head", () => {
    const room = { ...LANES, isPinned: true };
    const view = wholeView({ start: 10, perS: 60 }, room);
    expect(timeAt(view, 150)).toBeCloseTo(12.5, 9);
    expect(wholeView({ start: 10, perS: 60 }, LANES).start).toBe(0);
  });
});

describe("the marks of time", () => {
  // Numbers that touch each other cannot be read; too few say nothing.
  it("stand 56 px apart or more, and never more than the width of a small phone", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.4, max: 450, noNaN: true }), (perS) => {
        const { stepS, minorS } = ticks(perS);
        expect(stepS * perS).toBeGreaterThanOrEqual(56);
        expect(stepS * perS).toBeLessThanOrEqual(200);
        expect(Math.abs(stepS / minorS - Math.round(stepS / minorS))).toBeLessThan(1e-9);
      }),
    );
  });
});

describe("a finger that lets go", () => {
  // The way it slides may not depend on how many pictures a phone draws.
  it("slides the same way in many small steps as in one", () => {
    fc.assert(
      fc.property(fc.double({ min: -4000, max: 4000, noNaN: true }), fc.integer({ min: 1, max: 60 }), (v, n) => {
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

describe("the gap stays in sight while it is heard", () => {
  // The next correction needs the grip where the thumb already is.
  it("always shows the end of the gap, and the start of the playing if both fit", () => {
    fc.assert(
      fc.property(part, part, part, fc.double({ min: 0.5, max: 12, noNaN: true }), (zoom, place, where, wayS) => {
        const view = viewIn(LANES, zoom, place);
        const to = 1 + where * 40;
        const from = Math.max(0, to - wayS);
        const after = showBoth(view, from, to, LANES);
        const x = (t) => (t - after.start) * after.perS;
        expect(after.perS).toBe(view.perS);
        expect(x(to)).toBeGreaterThanOrEqual(0);
        expect(x(to)).toBeLessThanOrEqual(LANES.wide);
        const isShort = (to - from) * view.perS < 0.7 * LANES.wide;
        expect(!isShort || x(from) >= -1e-6).toBe(true);
      }),
    );
  });

  // Lanes that jump although everything is there make one lose the place.
  it("does not move when both are there already", () => {
    const view = { start: 10, perS: 30 };
    expect(showBoth(view, 12, 16, LANES)).toEqual(view);
  });
});
