/**
 * What the camera of an XR frame sees: the ray through the middle of the
 * screen, and where on the screen a place is.
 *
 * @see sight.ts.md
 */
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import type { AimRay } from 'gps-plus-slam-app-framework/utils/measured-point';
import {
  addScaled,
  dot,
  sub,
  unitOf,
} from 'gps-plus-slam-app-framework/utils/vector3';

/** The camera in raw WebXR: where it is, its axes, and its projection. */
export interface Sight {
  readonly eye: Vector3;
  readonly right: Vector3;
  readonly up: Vector3;
  /** Away from what it sees. */
  readonly back: Vector3;
  /** Column-major 4x4. */
  readonly projection: readonly number[];
}

/** The part of an `XRView` that is read. */
export interface SightView {
  readonly transform: { readonly matrix: ArrayLike<number> };
  readonly projectionMatrix: ArrayLike<number>;
}

const column = (m: ArrayLike<number>, i: number): Vector3 => [
  m[4 * i]!,
  m[4 * i + 1]!,
  m[4 * i + 2]!,
];

export function sightOf({ transform, projectionMatrix }: SightView): Sight {
  const { matrix } = transform;
  return {
    right: column(matrix, 0),
    up: column(matrix, 1),
    back: column(matrix, 2),
    eye: column(matrix, 3),
    projection: Array.from(projectionMatrix),
  };
}

/**
 * The ray through the middle of the screen, where the crosshair is. Taken
 * from the live projection: the camera's own axis need not go through the
 * middle.
 */
export function centreRay({
  eye,
  right,
  up,
  back,
  projection: p,
}: Sight): AimRay {
  const aside = addScaled(
    addScaled([-back[0], -back[1], -back[2]], right, p[8]! / p[0]!),
    up,
    p[9]! / p[5]!
  );
  return { origin: eye, direction: unitOf(aside) };
}

export interface ScreenPlace {
  readonly x: number;
  readonly y: number;
}

/** Tells where on a screen of this size (CSS pixels) a place in NUE is, or
 *  null for one behind the camera. */
export function screenPlacer(
  sight: Sight,
  size: { readonly width: number; readonly height: number }
): (place: Vector3) => ScreenPlace | null {
  const [eye, right, up, back] = [
    sight.eye,
    sight.right,
    sight.up,
    sight.back,
  ].map(webxrToNUE) as [Vector3, Vector3, Vector3, Vector3];
  const p = sight.projection;
  return (place) => {
    const to = sub(place, eye);
    const ahead = -dot(to, back);
    if (!(ahead > 0)) return null;
    // Column 2 shifts the middle; the rest of a projection's x and y is 0.
    const x = (p[0]! * dot(to, right)) / ahead - p[8]!;
    const y = (p[5]! * dot(to, up)) / ahead - p[9]!;
    return {
      x: ((x + 1) / 2) * size.width,
      y: ((1 - y) / 2) * size.height,
    };
  };
}
