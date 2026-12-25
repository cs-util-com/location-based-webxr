/**
 * Why these properties matter: hands, keys and frames of any length drive this
 * geometry far from the few values an example tries. A pivot that slips throws
 * a person out of the place, and a camera that overshoots makes them dizzy.
 */
import fc from "fast-check";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { expect, it } from "vitest";

import {
  easedView,
  goneTo,
  kept,
  moved,
  type Place,
  placeOf,
  turnedRound,
} from "./free-move.js";
import { type PathPose, turnBetween } from "./walk-path.js";

const within = (most: number) =>
  fc.double({ min: -most, max: most, noNaN: true });
const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });
const pointArb = fc.tuple(within(50), within(50), within(50));
const viewArb: fc.Arbitrary<PathPose> = fc.record({
  position: pointArb,
  yaw: within(7),
  pitch: within(1.45),
});
const apart = (a: Vector3, b: Vector3): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

it("leaves the point it turns round where it is, however far it turns", () => {
  fc.assert(
    fc.property(
      ...[viewArb, between(0.3, 60), within(7), within(4)],
      (view, farM, yaw, pitch) => {
        const pivot = moved(view, { ahead: farM }).position;
        const after = turnedRound(view, farM, yaw, pitch);
        expect(
          apart(moved(after, { ahead: farM }).position, pivot),
        ).toBeLessThan(1e-6);
        expect(Math.abs(after.pitch)).toBeLessThanOrEqual(1.45);
      },
    ),
  );
});

it("keeps everybody near the splats, and moves nobody twice", () => {
  fc.assert(
    fc.property(
      ...[viewArb, pointArb, between(0, 20)],
      (view, middle, farM) => {
        const place: Place = { solid: [], middle, farM };
        const once = kept(view, place);
        expect(apart(once.position, middle)).toBeLessThanOrEqual(
          Math.max(4, farM * 3) + 1e-6,
        );
        expect(apart(kept(once, place).position, once.position)).toBeLessThan(
          1e-6,
        );
      },
    ),
  );
});

it("comes nearer with every frame and gets there, however long they take", () => {
  fc.assert(
    fc.property(
      ...[viewArb, viewArb],
      fc.array(between(0.001, 0.25), { minLength: 1, maxLength: 20 }),
      (from, to, times) => {
        const left = (view: PathPose) => [
          apart(view.position, to.position),
          Math.abs(turnBetween(view.yaw, to.yaw)),
          Math.abs(to.pitch - view.pitch),
        ];
        let at = from;
        for (const dt of times) {
          const before = left(at);
          at = easedView(at, to, dt);
          left(at).forEach((l, i) =>
            expect(l).toBeLessThanOrEqual((before[i] ?? 0) + 1e-9),
          );
        }
        // Five more seconds are enough from anywhere.
        for (let i = 0; i < 300; i++) at = easedView(at, to, 1 / 60);
        expect(at).toBe(to);
      },
    ),
  );
});

it("goes towards what was tapped, never back and never through it", () => {
  fc.assert(
    fc.property(
      ...[viewArb, between(0.3, 30), within(1)],
      ...[between(0, 1), between(0, 3)],
      (view, ahead, x, share, leastM) => {
        const thing = moved(view, { ahead, right: x * ahead }).position;
        const place = placeOf([thing, thing, thing])!;
        const far = apart(view.position, thing);
        const gone = goneTo(place, view, { x, y: 0 }, { share, leastM })!;
        expect(gone.leftM).toBeLessThanOrEqual(far + 1e-6);
        expect(apart(gone.view.position, thing)).toBeCloseTo(gone.leftM, 5);
        expect(apart(gone.view.position, view.position)).toBeCloseTo(
          far - gone.leftM,
          5,
        );
      },
    ),
  );
});
