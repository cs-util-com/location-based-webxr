/**
 * Test geometry for where a reference point is shown: an alignment that
 * puts an odometry point at a chosen world point, and the ground distance
 * between two places. One copy for the unit and the property tests.
 *
 * Sidecar: `ref-point-geometry.ts.md`.
 */
import type { Matrix4 } from 'gps-plus-slam-app-framework/core';

/**
 * An alignment turned by `yaw` about up (column-major 4x4, NUE in and out)
 * that puts the odometry point `nue` at the world point `target`.
 */
export function alignmentPlacing(
  yaw: number,
  nue: readonly number[],
  target: readonly number[]
): Matrix4 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const turned = [
    c * nue[0]! + s * nue[2]!,
    nue[1]!,
    -s * nue[0]! + c * nue[2]!,
  ];
  return [
    c,
    0,
    -s,
    0,
    0,
    1,
    0,
    0,
    s,
    0,
    c,
    0,
    target[0]! - turned[0]!,
    target[1]! - turned[1]!,
    target[2]! - turned[2]!,
    1,
  ];
}

/** Ground distance in metres between two places (equirectangular, at the
 *  latitude of `b`: good to millimetres over the tens of metres used). */
export function metresBetween(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number }
): number {
  const north = (a.lat - b.lat) * 111_195;
  const east = (a.lon - b.lon) * 111_195 * Math.cos((b.lat * Math.PI) / 180);
  return Math.hypot(north, east);
}
