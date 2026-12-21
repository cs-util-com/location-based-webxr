/**
 * Why these tests matter: the pure rules of a geo pose (where it faces, a
 * turn about up, a lift, a bearing brought into [0, 360)) are shared by
 * the 3D editor and the phone's AR edits. They live outside `editor3d/`
 * so a phone module may import them, and without `three`, whose quaternion
 * maths they did before. A hand-written quaternion product that turned the
 * wrong way, or about the wrong axis, would turn every item the phone
 * moves: the differential properties hold the rules to three's own maths
 * over the whole range of rotations and turns.
 */
import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";

import {
  headingOfGeo,
  liftedGeo,
  norm360,
  turnedGeo,
} from "./geo-pose-rules.js";

const AT = { lat: 48.137, lon: 11.575, alt: 560 };
const RAD = Math.PI / 180;

const unitQuaternion = fc
  .tuple(
    fc.double({ min: -1, max: 1, noNaN: true }),
    fc.double({ min: -1, max: 1, noNaN: true }),
    fc.double({ min: -1, max: 1, noNaN: true }),
    fc.double({ min: -1, max: 1, noNaN: true }),
  )
  .filter((q) => Math.hypot(...q) > 0.1)
  .map((q): [number, number, number, number] => {
    const n = Math.hypot(...q);
    return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
  });

/** three's turn about up, as the 3D editor computed it. */
function threeTurned(
  rotation: readonly [number, number, number, number],
  deg: number,
): THREE.Quaternion {
  return new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(0, 1, 0), -deg * RAD)
    .multiply(new THREE.Quaternion(...rotation))
    .normalize();
}

describe("norm360", () => {
  it("brings any bearing into [0, 360) and gives an in-range value back exactly", () => {
    expect(norm360(-10)).toBe(350);
    expect(norm360(725)).toBe(5);
    expect(norm360(12.3)).toBe(12.3);
    expect(norm360(360)).toBe(0);
  });
});

describe("a pose's heading", () => {
  it("reads a heading-only pose's heading, and a rotation's bearing of its x axis", () => {
    expect(headingOfGeo({ ...AT, headingDeg: 30 })).toBeCloseTo(30, 9);
    expect(headingOfGeo({ ...AT, headingDeg: 12.3 })).toBe(12.3);
    const s = Math.sin(-Math.PI / 4);
    const c = Math.cos(-Math.PI / 4);
    // The rotation of -90 degrees about up faces east.
    expect(headingOfGeo({ ...AT, rotation: [0, s, 0, c] })).toBeCloseTo(90, 9);
    expect(headingOfGeo({ ...AT, rotation: [0, 0, 0, 1] })).toBeCloseTo(0, 9);
    expect(headingOfGeo({ ...AT })).toBe(0);
  });

  it("reads 0 for a rotation whose x axis points straight up", () => {
    // 90 degrees about east (z): x turns to up.
    const h = Math.SQRT1_2;
    expect(headingOfGeo({ ...AT, rotation: [0, 0, h, h] })).toBe(0);
  });

  it("matches three's bearing of the rotated x axis for any rotation", () => {
    fc.assert(
      fc.property(unitQuaternion, (rotation) => {
        const x = new THREE.Vector3(1, 0, 0).applyQuaternion(
          new THREE.Quaternion(...rotation),
        );
        fc.pre(Math.hypot(x.x, x.z) > 1e-3);
        const expected = norm360(Math.atan2(x.z, x.x) / RAD);
        const got = headingOfGeo({ ...AT, rotation });
        const diff = Math.abs(((got - expected + 540) % 360) - 180);
        expect(diff).toBeLessThan(1e-7);
      }),
    );
  });
});

describe("a turn", () => {
  it("keeps a heading-only pose heading-only, and turns a stored heading exactly", () => {
    expect(turnedGeo({ ...AT, headingDeg: 350 }, 15)).toEqual({
      ...AT,
      headingDeg: 5,
    });
    expect(turnedGeo({ ...AT, headingDeg: 10 }, 2.3).headingDeg).toBe(12.3);
  });

  it("turns a rotation clockwise seen from above, its heading in step", () => {
    const turned = turnedGeo(
      { ...AT, rotation: [0, 0, 0, 1], headingDeg: 0 },
      90,
    );
    expect(headingOfGeo(turned)).toBeCloseTo(90, 9);
    expect(turned.headingDeg).toBeCloseTo(90, 9);
    expect(turned.lat).toBe(AT.lat);
    expect(turned.alt).toBe(AT.alt);
  });

  it("leaves out a heading a tilted pose never had", () => {
    const t = Math.sin(Math.PI / 12);
    const turned = turnedGeo(
      { ...AT, rotation: [t, 0, 0, Math.cos(Math.PI / 12)] },
      40,
    );
    expect(turned.headingDeg).toBeUndefined();
    expect(turned.rotation).toBeDefined();
  });

  it("refuses an angle that is not finite", () => {
    expect(() => turnedGeo({ ...AT, headingDeg: 0 }, Number.NaN)).toThrow(
      RangeError,
    );
  });

  it("matches three's turn about up for any rotation and angle", () => {
    fc.assert(
      fc.property(
        unitQuaternion,
        fc.double({ min: -720, max: 720, noNaN: true }),
        (rotation, deg) => {
          const geo: QrGeoPose = { ...AT, rotation };
          const got = turnedGeo(geo, deg).rotation!;
          const want = threeTurned(rotation, deg);
          // q and -q are one rotation; three keeps the product's sign, and
          // so must the rule, so the comparison is component by component.
          expect(got[0]).toBeCloseTo(want.x, 12);
          expect(got[1]).toBeCloseTo(want.y, 12);
          expect(got[2]).toBeCloseTo(want.z, 12);
          expect(got[3]).toBeCloseTo(want.w, 12);
        },
      ),
    );
  });
});

describe("a lift", () => {
  it("lifts by metres, and refuses a lift that is not finite", () => {
    expect(liftedGeo({ ...AT, headingDeg: 0 }, -0.1).alt).toBeCloseTo(559.9, 9);
    expect(() => liftedGeo({ ...AT, headingDeg: 0 }, Infinity)).toThrow(
      RangeError,
    );
  });
});
