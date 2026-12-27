/**
 * Why these tests matter: the angles go straight into the figure's picture.
 * One that is not a number makes it vanish, and one that never comes back to
 * rest leaves it bent after the finger has gone.
 */
import fc from "fast-check";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  dragged,
  eased,
  type HeadAngles,
  LIMITS,
  phoneRotation,
  phoneTurn,
  REST,
  twisted,
} from "./head-angles";

const RAD = Math.PI / 180;
const any = (min: number, max: number) => fc.double({ min, max, noNaN: true });
const PIXELS = fc.record({ x: any(-1e4, 1e4), y: any(-1e4, 1e4) });
const ANGLES = fc.record({
  alpha: any(0, 360),
  beta: any(-180, 180),
  gamma: any(-90, 90),
});
const SCREEN = fc.constantFrom(0, 90, 180, 270);

/** False as well for what is not a number. */
const isWithin = ({ yaw, pitch, roll }: HeadAngles): boolean =>
  Math.abs(yaw) <= Math.PI + 1e-9 &&
  Math.abs(pitch) <= LIMITS.pitch + 1e-9 &&
  Math.abs(roll) <= LIMITS.roll + 1e-9;

describe("every gesture", () => {
  it("gives finite angles within the figure's limits, and rests again", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("head" as const, "body" as const),
        PIXELS,
        any(0, 2000),
        any(-10, 10),
        fc.array(any(0, 0.2), { minLength: 1, maxLength: 20 }),
        (part, by, span, turn, frames) => {
          const held = twisted(dragged(part, REST, by, span), turn);
          expect(isWithin(held)).toBe(true);
          let now = REST;
          for (const dt of frames) {
            now = eased(now, held, dt, 0.08);
            expect(isWithin(now)).toBe(true);
          }
          for (let s = 0; s < 4; s += 1 / 60) {
            now = eased(now, REST, 1 / 60, 0.2);
          }
          for (const angle of [now.yaw, now.pitch, now.roll]) {
            expect(Math.abs(angle)).toBeLessThan(1e-4);
          }
        },
      ),
    );
  });

  it("gives finite angles for any two poses of the phone", () => {
    fc.assert(
      fc.property(ANGLES, ANGLES, SCREEN, (a, b, screen) => {
        const [zero, now] = [a, b].map((one) => phoneRotation(one, screen)!);
        expect(isWithin(phoneTurn(zero!, now!))).toBe(true);
      }),
    );
  });
});

/** `from`, then turned by `angle` about an axis of the room. */
function turnedBy(
  from: readonly [number, number, number, number],
  axis: Vector3,
  angle: number,
): [number, number, number, number] {
  const q = new Quaternion()
    .setFromAxisAngle(axis, angle)
    .multiply(new Quaternion(...from));
  return [q.x, q.y, q.z, q.w];
}

describe("a phone turned by x degrees", () => {
  // The way people hold it: facing them, tipped back or forth by any amount
  // short of lying flat.
  const HELD = fc.record({
    alpha: any(0, 360),
    beta: any(20, 160),
    gamma: fc.constant(0),
  });

  it.each([
    ["yaw", Math.PI],
    ["pitch", LIMITS.pitch],
    ["roll", LIMITS.roll],
  ] as const)("gives the head x degrees of %s", (channel, most) => {
    fc.assert(
      fc.property(HELD, any(-60, 60), (held, deg) => {
        const zero = phoneRotation(held, 0)!;
        const ahead = new Vector3(0, 0, -1).applyQuaternion(
          new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            held.alpha * RAD,
          ),
        );
        const axis = {
          yaw: new Vector3(0, 1, 0),
          pitch: new Vector3(-ahead.z, 0, ahead.x),
          roll: ahead.clone().negate(),
        }[channel];
        const turn = phoneTurn(zero, turnedBy(zero, axis, deg * RAD));
        const wanted = Math.max(-most, Math.min(most, deg * RAD));
        const others = { yaw: 0, pitch: 0, roll: 0, [channel]: wanted };
        for (const each of ["yaw", "pitch", "roll"] as const) {
          expect(turn[each]).toBeCloseTo(others[each], 6);
        }
      }),
    );
  });
});
