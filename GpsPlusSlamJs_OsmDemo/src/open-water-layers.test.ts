/**
 * The exact water on this page's own ground: what the shared view
 * (`gps-plus-slam-globe/city`) cannot test, because it hangs on this app's
 * layers or on the library's fountains.
 */
import { FountainSpray } from "gps-plus-slam-app-framework/visualization/fountain-spray";
import { OpenWaterView, type CityWater } from "gps-plus-slam-globe/city";
import { enuFrameAt, fountainJets } from "osm-h3";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { partShift } from "./held-city.js";
import { GROUND_OFFSET, groundLift, WATER_LIFT_M } from "./layer-order.js";

/** One flat triangle of water round `at`, in one block of 20 m. */
function waterAt(x: number, z: number): CityWater {
  return {
    surface: {
      positions: Float32Array.from([x, 0, z, x + 9, 0, z, x, 0, z - 9]),
      waves: Float32Array.from([1, 1, 1]),
      shoreM: Float32Array.from([0, 3, 24]),
      surf: Float32Array.from([1, 1, 1]),
      flow: new Float32Array(6),
      wake: new Float32Array(3),
      indices: Uint32Array.from([0, 1, 2]),
      blocks: Float32Array.from([x, 0, z, 20]),
    },
    jets: [],
    box: { minX: -9, minY: -9, maxX: 9, maxY: 9 },
  };
}

/** A camera at eye height that looks along -z. */
function camera(): THREE.PerspectiveCamera {
  const eye = new THREE.PerspectiveCamera(55, 1.4, 0.5, 5000);
  eye.position.set(0, 10, 0);
  eye.updateMatrixWorld(true);
  return eye;
}

const HERE = { lat: 41.9, lng: 12.5 };
const FRAME = enuFrameAt(HERE);
const STILL = {
  placement: { frameOrigin: HERE },
  shift: { x: 0, y: 0, up: 0 },
};

function view(look: "still" | "moving", built?: CityWater) {
  const parent = new THREE.Group();
  const water = new OpenWaterView(parent, look, {
    liftM: WATER_LIFT_M,
    shiftBetween: partShift,
  });
  if (built !== undefined) water.show(built, STILL);
  return { parent, water };
}

describe("the exact water on the demo's ground", () => {
  // Why this test matters: many fountains are mapped as a basin with a point in
  // it. The basin is drawn without the models too, and was left without a jet.
  it("has one jet for a basin with a point in it, models shown or not", () => {
    const at = (x: number, y: number) => FRAME.toLatLng({ x, y });
    const tags = { amenity: "fountain" };
    const ring = [at(-4, 56), at(4, 56), at(4, 64), at(-4, 64), at(-4, 56)];
    const jets = fountainJets(
      [
        { type: "way", id: 1, tags, geometry: ring },
        { type: "node", id: 2, tags, position: at(1, 61) },
      ],
      { frame: FRAME, groundHeightM: () => 0 },
    );
    const built = { ...waterAt(0, 100), jets };
    const { water } = view("moving");
    const drawn = vi.spyOn(FountainSpray.prototype, "setJets");
    try {
      for (const withModels of [false, true, false]) {
        water.show(built, STILL, withModels);
        const [now] = drawn.mock.lastCall!;
        expect(now).toHaveLength(1);
        // The point stands 1 m beside the basin's middle.
        expect(now[0]!.x).toBeCloseTo(withModels ? 1 : 0, 3);
        expect(water.wantsFrame(camera())).toBe(true);
      }
    } finally {
      drawn.mockRestore();
    }
  });

  /**
   * The depth a flat face `liftM` over the ground is drawn with, 24 bits, seen
   * from `distanceM` at `pitchDeg`: with the slope part of its offset, which is
   * how much the depth changes from one pixel to the next.
   */
  const depthOf = (
    liftM: number,
    offset: Pick<
      THREE.Material,
      "polygonOffset" | "polygonOffsetFactor" | "polygonOffsetUnits"
    >,
    [distanceM, pitchDeg]: readonly [number, number],
  ): number => {
    const [near, far] = [0.5, 2400];
    const down = (pitchDeg * Math.PI) / 180;
    const eyeM = distanceM * Math.sin(down);
    /** The depth where the ray `turn` under the middle one meets the face. */
    const at = (turn: number): number => {
      const range = (eyeM - liftM) / Math.sin(down + turn);
      const z = range * Math.cos(turn);
      return (far / (far - near)) * (1 - near / z);
    };
    const pixel = (55 * Math.PI) / 180 / 700;
    const slope = Math.abs(at(pixel) - at(0));
    return offset.polygonOffset
      ? at(0) +
          offset.polygonOffsetFactor * slope +
          offset.polygonOffsetUnits * 2 ** -24
      : at(0);
  };

  const VIEWS = [60, 160, 500, 900, 2000].flatMap((distanceM) =>
    [5, 20, 45, 80, 90].map((pitchDeg) => [distanceM, pitchDeg] as const),
  );

  // Why this test matters: pulled towards the camera, the water beat the 6 cm
  // to the road over it at a flat angle, and low bridges sank in their canals.
  it("lies over the ground and under every road, from near and far", () => {
    const { water } = view("still", waterAt(0, -100));
    const { material } = water.object.children[0] as THREE.Mesh;
    const plain = new THREE.MeshBasicMaterial();
    for (const eye of VIEWS) {
      const surface = depthOf(WATER_LIFT_M, material as THREE.Material, eye);
      const road = depthOf(groundLift("roads"), plain, eye);
      const ground = depthOf(0, GROUND_OFFSET, eye);
      expect(road, `the road at ${eye.join(" m, ")}`).toBeLessThan(surface);
      // Two steps: each of the two is rounded on its own triangles.
      expect(surface, `the ground at ${eye.join(" m, ")}`).toBeLessThan(
        ground - 2 * 2 ** -24,
      );
    }
  });
});
