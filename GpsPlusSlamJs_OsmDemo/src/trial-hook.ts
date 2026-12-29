/**
 * A handle for picture scripts, only on a page opened with a `try` key: aims
 * the camera from metres round the scene's origin, on the ground of that spot.
 * A trial: no sidecar and no test yet.
 */
import * as THREE from "three";

export interface TrialView {
  readonly east: number;
  readonly north: number;
  readonly distanceM: number;
  readonly yawDeg: number;
  readonly pitchDeg: number;
  /** The point looked at, metres over the ground. */
  readonly upM?: number;
}

interface HookView {
  readonly ground: () => THREE.Object3D;
  lookAtFrom(
    target: { x: number; y: number; z: number },
    distanceM: number,
  ): void;
  setViewAngles(angles: { yawDeg: number; pitchDeg: number }): void;
  cost(): unknown;
  tries(names: readonly string[]): void;
}

/** The names a link asks for: `try=grass,bushes`. */
export function triesOf(search: string): readonly string[] | undefined {
  const raw = new URLSearchParams(search).get("try");
  return raw === null ? undefined : raw.split(",").filter((s) => s !== "");
}

export function installTrialHook(view: HookView): void {
  const ray = new THREE.Raycaster();
  const heightAt = (x: number, z: number): number => {
    ray.set(new THREE.Vector3(x, 5000, z), new THREE.Vector3(0, -1, 0));
    return ray.intersectObject(view.ground(), false)[0]?.point.y ?? 0;
  };
  (globalThis as Record<string, unknown>)["__trial"] = {
    aim(v: TrialView) {
      const [x, z] = [v.east, -v.north];
      const y = heightAt(x, z) + (v.upM ?? 0);
      view.lookAtFrom({ x, y, z }, v.distanceM);
      view.setViewAngles({ yawDeg: v.yawDeg, pitchDeg: v.pitchDeg });
      return y;
    },
    tries: (names: readonly string[]) => {
      view.tries(names);
    },
    cost: () => view.cost(),
  };
}
