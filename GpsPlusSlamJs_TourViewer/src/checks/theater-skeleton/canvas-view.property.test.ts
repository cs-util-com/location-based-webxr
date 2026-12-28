/**
 * Why these tests matter: a hand is found by zooming in on it. When the place
 * under the fingers slides away, a person has to look for it again each time.
 */
import fc from "fast-check";
import { expect, it } from "vitest";
import {
  panned,
  pinched,
  toCanvas,
  toScreen,
  ZOOM,
  zoomedAt,
  type Place,
} from "./canvas-view";

const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });
const size = { w: 390, h: 844 };
const finger = fc.record({ x: between(0, 390), y: between(0, 844) });
const view = fc.record({
  x: between(-3, 3),
  y: between(-3, 3),
  px: between(ZOOM.least, ZOOM.most),
});
const apart = (a: Place, b: Place): number => Math.hypot(a.x - b.x, a.y - b.y);

it("a wheel keeps what is under it, and never leaves its range", () => {
  fc.assert(
    fc.property(view, finger, between(0.01, 100), (from, at, times) => {
      const to = zoomedAt(from, size, at, times);
      expect(
        apart(toScreen(to, size, toCanvas(from, size, at)), at),
      ).toBeLessThan(1e-4);
      expect(to.px).toBeGreaterThanOrEqual(ZOOM.least);
      expect(to.px).toBeLessThanOrEqual(ZOOM.most);
    }),
  );
});

it("two fingers keep what was in their middle, also at the end of the range", () => {
  const pair = fc.tuple(finger, finger);
  fc.assert(
    fc.property(view, pair, pair, (from, [a, b], [p, q]) => {
      const to = pinched(from, size, [a, b], [p, q]);
      const middle = (s: Place, t: Place) => ({
        x: (s.x + t.x) / 2,
        y: (s.y + t.y) / 2,
      });
      const on = toCanvas(from, size, middle(a, b));
      expect(apart(toScreen(to, size, on), middle(p, q))).toBeLessThan(1e-4);
    }),
  );
});

it("one finger takes what is under it along", () => {
  fc.assert(
    fc.property(view, finger, finger, (from, a, b) => {
      const to = panned(from, { x: b.x - a.x, y: b.y - a.y });
      expect(
        apart(toScreen(to, size, toCanvas(from, size, a)), b),
      ).toBeLessThan(1e-4);
    }),
  );
});
