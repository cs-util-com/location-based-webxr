import { OpenWaterSurface } from "gps-plus-slam-app-framework/visualization/atmosphere/open-water-surface";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  OpenWaterView,
  WATER_NEAR,
  WATER_MOVES_M,
  type CityWater,
  type OpenWaterGround,
} from "./open-water-view.js";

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
    box: { minX: -2400, minY: -2400, maxX: 2400, maxY: 2400 },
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
/** Metres of a degree, to place frames: flat is enough for these tests. */
const DEGREE_M = { lat: 111_000, lng: 83_000 };
const GROUND: OpenWaterGround = {
  liftM: 0.02,
  shiftBetween: ({ frameOrigin: built }, { frameOrigin: now }) => ({
    x: (built.lng - now.lng) * DEGREE_M.lng,
    y: (built.lat - now.lat) * DEGREE_M.lat,
    up: 0,
  }),
};
const placed = (x: number, y: number, up: number) => ({
  placement: { frameOrigin: HERE },
  shift: { x, y, up },
});
const STILL = placed(0, 0, 0);

function view(look: "still" | "moving", built?: CityWater) {
  const parent = new THREE.Group();
  const water = new OpenWaterView(parent, look, GROUND);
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
      const frameOrigin = {
        lat: HERE.lat + moved.y / DEGREE_M.lat,
        lng: HERE.lng + moved.x / DEGREE_M.lng,
      };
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
});
