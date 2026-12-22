/**
 * The pure rules of a geo pose that both the 3D editor and the phone's AR
 * edits follow: where it faces, a turn about up, a lift, and a bearing
 * brought into [0, 360). The poses are the tour's (latitude, longitude, an
 * ellipsoidal altitude, and a heading or a rotation in the north-up-east
 * frame). No `three`: the one quaternion product a turn needs is written
 * out, so a phone module can import these without the 3D view's
 * dependencies.
 *
 * @see geo-pose-rules.ts.md
 */
import { deriveVerticalHeading } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import { normalizeBearingDeg } from "gps-plus-slam-app-framework/utils/bearing-degrees";
import { nueBearingDeg } from "gps-plus-slam-app-framework/utils/nue-bearing";

type Quaternion = [number, number, number, number];

const RAD = Math.PI / 180;

function must(ok: boolean, message: string): void {
  if (!ok) throw new RangeError(message);
}

/** `deg` in [0, 360); an in-range value comes back exactly. */
export function norm360(deg: number): number {
  return normalizeBearingDeg(deg);
}

/**
 * Where a pose faces (degrees clockwise from north, in [0, 360)): a
 * heading-only pose's heading; a rotation's bearing of its x axis (the
 * format's heading, `deriveVerticalHeading`'s convention); 0 for a
 * rotation whose x axis points straight up or down.
 */
export function headingOfGeo(geo: QrGeoPose): number {
  if (geo.rotation === undefined) return norm360(geo.headingDeg ?? 0);
  const [x, y, z, w] = geo.rotation;
  // The x axis rotated by the quaternion; north-up-east: x north, z east.
  const north = 1 - 2 * (y * y + z * z);
  const east = 2 * (x * z - w * y);
  return nueBearingDeg(north, east) ?? 0;
}

/** `geo` turned `deg` clockwise (seen from above) about up, in place. */
export function turnedGeo(geo: QrGeoPose, deg: number): QrGeoPose {
  must(Number.isFinite(deg), `a turn must be finite, got ${deg}`);
  if (geo.rotation === undefined) {
    return { ...geo, headingDeg: norm360((geo.headingDeg ?? 0) + deg) };
  }
  // The format's heading h is the rotation of -h about up: the turn about
  // up (0, s, 0, c) times the pose's rotation.
  const s = Math.sin((-deg * RAD) / 2);
  const c = Math.cos((-deg * RAD) / 2);
  const [bx, by, bz, bw] = geo.rotation;
  const rotation = normalized([
    c * bx + s * bz,
    c * by + s * bw,
    c * bz - s * bx,
    c * bw - s * by,
  ]);
  const headingDeg = deriveVerticalHeading(rotation);
  const { headingDeg: _was, ...rest } = geo;
  return {
    ...rest,
    rotation,
    ...(headingDeg === undefined ? {} : { headingDeg }),
  };
}

/** `geo` lifted `m` metres (down when negative). */
export function liftedGeo(geo: QrGeoPose, m: number): QrGeoPose {
  must(Number.isFinite(m), `a lift must be finite, got ${m}`);
  return { ...geo, alt: geo.alt + m };
}

/** `q` of unit length; the identity for a zero quaternion. */
function normalized(q: Quaternion): Quaternion {
  const n = Math.hypot(...q);
  if (n === 0) return [0, 0, 0, 1];
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
