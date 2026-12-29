import { FountainSpray } from "gps-plus-slam-app-framework/visualization/fountain-spray";
import { OpenWaterSurface } from "gps-plus-slam-app-framework/visualization/atmosphere/open-water-surface";
import { enuFrameAt, fountainJets } from "osm-h3";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { GROUND_OFFSET, groundLift, WATER_LIFT_M } from "./layer-order.js";
import { OpenWaterView, WATER_NEAR, WATER_MOVES_M } from "./open-water.js";
import type { CityWater } from "./worker/city-water.js";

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
const placed = (x: number, y: number, up: number) => ({
  placement: { frameOrigin: HERE },
  shift: { x, y, up },
});
const STILL = placed(0, 0, 0);

function view(look: "still" | "moving", built?: CityWater) {
  const parent = new THREE.Group();
  const water = new OpenWaterView(parent, look);
  if (built !== undefined) water.show(built, STILL);
  return { parent, water };
}

describe("OpenWaterView", () => {
  // Why this test matters: this answer is what asks for the next frame. A yes
  // for water nobody sees keeps a phone drawing the same picture for ever.
  it("moves for water that is near and in view, and for no other", () => {
    const moves = (built?: CityWater) =>
      view("moving", built).water.wantsFrame(camera());
    expect(moves(waterAt(0, -100))).toBe(true);
    expect(moves(waterAt(0, 100))).toBe(false);
    expect(moves(waterAt(900, -100))).toBe(false);
    expect(moves(waterAt(0, -WATER_MOVES_M - 50))).toBe(false);
    expect(moves()).toBe(false);
  });

  // Why this test matters: a fountain in a dry city moves too.
  it("moves for a jet that is near and in view", () => {
    const jet = { x: 0, y: 60, baseM: 1, heightM: 3, shown: "always" } as const;
    const dry = { ...waterAt(0, 100), jets: [jet] };
    expect(view("moving", dry).water.wantsFrame(camera())).toBe(true);
    const behind = { ...dry, jets: [{ ...jet, y: -60 }] };
    expect(view("moving", behind).water.wantsFrame(camera())).toBe(false);
  });

  // Why this test matters: with the points of interest switched off a fountain
  // lost its model and its jet rose from the bare ground.
  it("has no jet on a model that is not drawn, and keeps the basins'", () => {
    const jet = { x: 0, y: 60, baseM: 1, heightM: 3 };
    const moves = (onModel: boolean, ...switched: boolean[]) => {
      const shown = onModel ? "with-models" : "always";
      const built = { ...waterAt(0, 100), jets: [{ ...jet, shown } as const] };
      const { water } = view("moving", built);
      for (const withModels of switched) water.show(built, STILL, withModels);
      return water.wantsFrame(camera());
    };
    expect(moves(true, false)).toBe(false);
    expect(moves(true, false, true)).toBe(true);
    expect(moves(false, false)).toBe(true);
  });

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

  // Why this test matters: `still` is the look for a phone and for people who
  // asked their system for less motion.
  it("never moves in the still look", () => {
    const { water } = view("still", waterAt(0, -100));
    expect(water.wantsFrame(camera())).toBe(false);
    water.advance(0);
    water.advance(40);
    expect(water.seconds).toBe(0);
  });

  // Why this test matters: after a pause of a minute the waves would jump.
  it("goes on where it stopped", () => {
    const { water } = view("moving", waterAt(0, -100));
    water.advance(1000);
    water.advance(1040);
    expect(water.seconds).toBeCloseTo(0.04, 6);
    water.advance(61_000);
    expect(water.seconds).toBeLessThan(0.2);
  });

  // Why this test matters: the city's frame moves with the user, and water
  // left behind lies beside its river.
  it("stands where the shift puts it, and is looked for there", () => {
    const { water } = view("moving", waterAt(0, 100));
    water.show(waterAt(0, 100), placed(0, 200, 3));
    const object = water.object.children[0]!;
    expect(object.position.z).toBe(-200);
    expect(object.position.y).toBeGreaterThan(3);
    expect(water.wantsFrame(camera())).toBe(true);
  });

  // Why this test matters: when the user walks on, the water is built again in
  // another frame. Waves that belong to the frame would all jump at once.
  it("keeps the waves in their place when the frame moves", () => {
    const { water } = view("moving", waterAt(0, -100));
    const moved = { x: 700, y: -250 };
    const origin = vi.spyOn(OpenWaterSurface.prototype, "setPatternOrigin");
    try {
      const frameOrigin = FRAME.toLatLng(moved);
      const { shift } = STILL;
      water.show(waterAt(0, -100), { placement: { frameOrigin }, shift });
      const [x, z] = origin.mock.lastCall!;
      expect(x).toBeCloseTo(moved.x, 0);
      expect(z).toBeCloseTo(-moved.y, 0);
      // A jump to another city begins anew: far numbers lose their digits.
      const far = { placement: { frameOrigin: { lat: 12, lng: 77 } }, shift };
      water.show(waterAt(0, -100), far);
      expect(origin.mock.lastCall!.map(Math.abs)).toEqual([0, 0]);
    } finally {
      origin.mockRestore();
    }
  });

  // Why this test matters: a buffer kept for every load of a walk fills the
  // graphics memory; a program linked again stops the page for it.
  it("frees the old water and keeps its material", () => {
    const { water } = view("still", waterAt(0, -100));
    const mesh = water.object.children[0] as THREE.Mesh;
    const { geometry, material } = mesh;
    let freed = 0;
    geometry.addEventListener("dispose", () => (freed += 1));
    const next = waterAt(5, -100);
    water.show(next, STILL);
    expect(freed).toBe(1);
    const now = mesh.geometry;
    water.show(next, STILL);
    expect(mesh.geometry).toBe(now);
    expect(mesh.material).toBe(material);
    water.show(undefined, undefined);
    expect(mesh.visible).toBe(false);
    expect(water.isShown).toBe(false);
  });

  // Why this test matters: where the surface begins to fade, the paint below
  // must already be whole, or a rim of land shines through the water.
  it("fades only over paint that is whole again", () => {
    expect(WATER_NEAR.shore.toM).toBeLessThanOrEqual(WATER_NEAR.surface.fromM);
    expect(WATER_MOVES_M).toBeLessThanOrEqual(WATER_NEAR.surface.fromM);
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
