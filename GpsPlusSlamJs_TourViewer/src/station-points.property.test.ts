/**
 * Why these tests matter: a viewpoint and an aim point are numbers in the
 * station's frame. When that frame changes under them, or when the item
 * they were made from is corrected, a wrong rewrite puts a picture metres
 * from where it lined up, or turns an arrow the wrong way, and nothing on
 * the page says so. Swept over stations of any heading up to 60 m apart,
 * items up to 40 m from the zero and points up to 40 m from their station,
 * the reach of one visit (farther apart, two frames measure a degree of
 * longitude differently: 1 mm at 100 m times 60 m):
 * - kept in the world, a point is at the same spot before and after;
 * - taken along, it is seen from the item as before;
 * both within a millimetre and a hundredth of a degree.
 */
import fc from "fast-check";
import { mintQrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { localPoseOf } from "gps-plus-slam-app-framework/ar/tour-station-pose";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { objectPoseNue } from "./content-placement.js";
import { withPointsAlong, withPointsInWorld } from "./station-points.js";

// The geodesy is licence-gated; building a store activates it.
createSlamAppStore({ storageBackend: new NullStorageBackend() });

const ZERO = { lat: 47.5, lon: 8.7 };
type Triple = [number, number, number];
type Q = [number, number, number, number];

const signed = (max: number) => fc.double({ min: -max, max, noNaN: true });
const turn = fc.tuple(signed(180), signed(60)).map(([yaw, tilt]): Q => {
  const q = new Quaternion()
    .setFromAxisAngle(new Vector3(0, 1, 0), (yaw * Math.PI) / 180)
    .multiply(
      new Quaternion().setFromAxisAngle(
        new Vector3(0, 0, 1),
        (tilt * Math.PI) / 180,
      ),
    );
  return [q.x, q.y, q.z, q.w];
});
const at = (max: number, up: number) =>
  fc.tuple(signed(max), signed(up), signed(max));

function geoAt([n, u, e]: Triple, rotation: Q): QrGeoPose {
  return mintQrGeoPose({
    worldNuePosition: { x: n, y: 400 + u, z: e },
    worldNueRotation: rotation,
    zero: ZERO,
  });
}
/** A station turned any way about up. */
const station = fc
  .tuple(at(20, 5), signed(180))
  .map(([p, deg]) =>
    geoAt(p, [
      0,
      Math.sin((deg * Math.PI) / 360),
      0,
      Math.cos((deg * Math.PI) / 360),
    ]),
  );
const item = fc.tuple(at(28, 5), turn).map(([p, q]) => geoAt(p, q));
const point = fc.record({ position: at(28, 5), rotation: turn });

function matrixOf(position: readonly number[], rotation: readonly number[]) {
  return new Matrix4().compose(
    new Vector3().fromArray(position),
    new Quaternion().fromArray(rotation),
    new Vector3(1, 1, 1),
  );
}
function worldOf(geo: QrGeoPose): Matrix4 {
  const { positionNue, rotationNue } = objectPoseNue(geo, ZERO);
  return matrixOf(positionNue, rotationNue);
}
function expectSame(a: Matrix4, b: Matrix4): void {
  const [p, q, r, s] = [
    new Vector3(),
    new Quaternion(),
    new Vector3(),
    new Quaternion(),
  ];
  a.decompose(p, q, new Vector3());
  b.decompose(r, s, new Vector3());
  expect(p.distanceTo(r)).toBeLessThan(1e-3);
  expect((q.angleTo(s) * 180) / Math.PI).toBeLessThan(1e-2);
}

type Point = { position: Triple; rotation: Q };
function picture(geo: QrGeoPose, { position, rotation }: Point) {
  return {
    id: "it",
    kind: "picture",
    view: "thenNow",
    geo,
    viewpoint: { position, rotation, hfovDeg: 56, distanceM: 6 },
  } as unknown as Extract<TourObject, { kind: "picture" }>;
}
function sign(geo: QrGeoPose, pointsTo: Triple) {
  return {
    id: "it",
    kind: "shortText",
    view: "sign",
    geo,
    pointsTo,
  } as unknown as Extract<TourObject, { kind: "shortText" }>;
}
const viewpointOf = (object: TourObject) => {
  const { viewpoint } = object as ReturnType<typeof picture>;
  return matrixOf(viewpoint!.position, viewpoint!.rotation);
};
const aimOf = (object: TourObject) =>
  matrixOf((object as ReturnType<typeof sign>).pointsTo!, [0, 0, 0, 1]);

describe("a point an item keeps in its station's frame", () => {
  it("stays where it is in the world when the station's frame is another", () => {
    fc.assert(
      fc.property(station, station, item, point, (from, to, geo, p) => {
        expectSame(
          worldOf(to).multiply(
            viewpointOf(withPointsInWorld(picture(geo, p), from, to)),
          ),
          worldOf(from).multiply(viewpointOf(picture(geo, p))),
        );
        const spotOf = (frame: QrGeoPose, object: TourObject) =>
          new Vector3().setFromMatrixPosition(
            worldOf(frame).multiply(aimOf(object)),
          );
        const aim = sign(geo, p.position);
        expect(
          spotOf(to, withPointsInWorld(aim, from, to)).distanceTo(
            spotOf(from, aim),
          ),
        ).toBeLessThan(1e-3);
      }),
    );
  });

  it("taken along with the item's correction, is seen from the item as before", () => {
    fc.assert(
      fc.property(station, item, item, point, (frame, was, geo, p) => {
        const seen = (object: TourObject, stands: QrGeoPose) =>
          worldOf(stands)
            .invert()
            .multiply(worldOf(frame))
            .multiply(viewpointOf(object));
        const before = picture(was, p);
        const after = withPointsAlong({ ...before, geo }, was, frame);
        expectSame(seen(after, geo), seen(before, was));
        expect(after.geo).toBe(geo);
      }),
    );
  });

  // Why: a visit settles more than once (a Finish, then its end); an item
  // that did not move must come back the same object, or the repeat would
  // be a step of its own that rounds the viewpoint again.
  it("is not touched when nothing moved", () => {
    fc.assert(
      fc.property(station, item, point, (frame, geo, p) => {
        const object = picture(geo, p);
        expect(withPointsAlong(object, { ...geo }, frame)).toBe(object);
        expect(withPointsInWorld(object, frame, { ...frame })).toBe(object);
      }),
    );
  });

  // Why: the format drops an aim point past 1000 m and refuses a tour with
  // a viewpoint past 10 km. Near the bound the arrow must keep its
  // direction, and the tour must stay readable. The station moves 200 m.
  it("stays within the format's bound, an arrow still pointing its way", () => {
    const from = geoAt([0, 0, 0], [0, 0, 0, 1]);
    const to = geoAt([-200, 0, 0], [0, 0, 0, 1]);
    const stands = geoAt([-150, 0, 10], [0, 0, 0, 1]);
    const { pointsTo } = withPointsInWorld(
      sign(stands, [950, 2, 400]),
      from,
      to,
    ) as ReturnType<typeof sign>;
    expect(pointsTo![0]).toBeCloseTo(1000, 6);
    const [n, , e] = localPoseOf(stands, to).position;
    expect((pointsTo![2] - e) / (pointsTo![0] - n)).toBeCloseTo(390 / 1100, 5);
    const far = withPointsInWorld(
      picture(stands, { position: [9900, 1.6, 0], rotation: [0, 0, 0, 1] }),
      from,
      to,
    ) as ReturnType<typeof picture>;
    expect(far.viewpoint!.position[0]).toBe(10_000);
  });
});
