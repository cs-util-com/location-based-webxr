/**
 * Where the camera stands so that everybody on the stage is seen whole.
 *
 * Sidecar: `framing.ts.md`.
 */

import { MathUtils, type PerspectiveCamera } from "three";

/** What has to be seen, metres. */
export interface Extent {
  /** How high a figure's picture reaches. */
  readonly tallM: number;
  /** How far it reaches to each side of its feet. */
  readonly halfWideM: number;
  /** Where feet come to, from the stage's middle; at least one. */
  readonly spots: readonly { readonly x: number; readonly z: number }[];
}

/** Round the stage and up, radians. */
export interface CameraWay {
  readonly yaw: number;
  readonly pitch: number;
}

/** Air around it. */
const AIR = 1.05;
/** The feet stand this low in the picture, from -1 (its lower edge) to 1:
 *  what is left of its height is above the heads. */
const FEET_AT = -0.76;

/** Puts `camera` that way from the stage's middle, as near as it can be, and
 *  the feet near the lower edge. */
export function placeCamera(
  camera: PerspectiveCamera,
  { tallM, halfWideM, spots }: Extent,
  { yaw, pitch }: CameraWay,
): void {
  const up = Math.tan(MathUtils.degToRad(camera.fov / 2));
  const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)];
  const half = tallM / 2;
  const seen = spots.map(({ x, z }) => ({
    aside: Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw)),
    towards: x * Math.sin(yaw) + z * Math.cos(yaw),
  }));
  const far = Math.max(
    ...seen.map(({ aside, towards }) => {
      // From above, the way over the stage counts in the height as well.
      const across = (AIR * (halfWideM + aside)) / (up * camera.aspect);
      const high = (AIR * (half * cos + Math.abs(towards) * sin)) / up;
      const near = towards * cos + half * sin;
      // Someone aside turns to the camera, one side of the picture nearer.
      const turned = (halfWideM * aside) / Math.max(across, high);
      return Math.max(across, high) + near + turned;
    }),
  );
  camera.position.set(
    Math.sin(yaw) * cos * far,
    half + sin * far,
    Math.cos(yaw) * cos * far,
  );
  camera.lookAt(0, half, 0);

  const lowest = Math.min(
    ...seen.map(
      ({ towards }) =>
        -(half * cos + towards * sin) /
        (up * (far + half * sin - towards * cos)),
    ),
  );
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[9] += Math.max(0, lowest - FEET_AT);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/** Never below the floor, nor straight from above. */
const PITCH = { from: 0.05, to: 0.6 } as const;

/** The way after a finger went by `by` px on a screen `widthPx` wide: all of
 *  its width is half of the way round. The stage goes with the finger. */
export function walkedRound(
  { yaw, pitch }: CameraWay,
  by: { readonly x: number; readonly y: number },
  widthPx: number,
): CameraWay {
  const rate = Math.PI / Math.max(1, widthPx);
  return {
    yaw: yaw - by.x * rate,
    pitch: MathUtils.clamp(pitch + by.y * rate, PITCH.from, PITCH.to),
  };
}
