import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  BOX,
  FRAME,
  groundOf,
  rectOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { buildGrassCover, GRASS_KIND, grassAt } from "../mesh/grass-cover.js";
import { GRASS_FIELDS, GRASS_PATCH_TRIANGLES } from "./grass-blades.js";
import {
  GRASS_LEVELS,
  GRASS_MAX_PATCHES,
  GRASS_REACH_M,
  GrassField,
} from "./grass-field.js";

const meadow = rectOf(1, { landuse: "meadow" }, [900, 900]);
const coverOf = (features: readonly OsmFeature[]) =>
  buildGrassCover(features, {
    frame: FRAME,
    box: BOX,
    groundHeightM: groundOf((x) => x * 0.1),
  });

/** A camera at a place, `up` over sea level, looking north and `down`. */
const cameraAt = (x: number, up: number, y: number, aspect = 1.5, down = 5) => {
  const camera = new THREE.PerspectiveCamera(50, aspect, 0.1, 5000);
  camera.position.set(x, up, -y);
  camera.rotation.x = (-down * Math.PI) / 180;
  return camera;
};

const fieldOf = (features: readonly OsmFeature[]) => {
  const field = new GrassField((into) => into.setRGB(0.1, 0.2, 0.05));
  field.show(coverOf(features));
  return field;
};

/** The patches drawn, as the shader gets them. */
const patchesOf = (field: GrassField) => {
  const place = field.mesh.geometry.getAttribute(
    "grassPlace",
  ) as THREE.InterleavedBufferAttribute;
  return Array.from({ length: field.drawn.patches }, (_, i) => {
    const n = Array.from(
      place.data.array.slice(i * GRASS_FIELDS, (i + 1) * GRASS_FIELDS),
    );
    const side = n[3]!;
    return {
      side,
      x: n[0]! + side / 2,
      y: -n[2]! + side / 2,
      up: n[1]! + ((n[4]! - n[5]!) * side) / 2,
      kind: n[11]!,
      to: n[13]!,
      tufts: n[14]!,
    };
  });
};

describe("GrassField", () => {
  it("plants what the camera sees, in front of it and no farther", () => {
    const field = fieldOf([meadow]);
    field.follow(cameraAt(0, 1.7, 0), true);
    const patches = patchesOf(field);
    expect(patches.length).toBeGreaterThan(100);
    for (const { x, y, side } of patches) {
      expect(y).toBeGreaterThan(-side);
      expect(Math.hypot(x, y)).toBeLessThan(GRASS_REACH_M + side);
    }
    expect(patches.every(({ kind }) => kind === GRASS_KIND.meadow)).toBe(true);
  });

  // Why this test matters: the grass is the one thing of the scene whose cost
  // grows with the view, and a phone's budget for it is 60,000 triangles.
  it("keeps to its budget in every direction and at every height", () => {
    const field = fieldOf([meadow]);
    for (const up of [0.5, 1.7, 5, 30, 150]) {
      for (const aspect of [0.5, 1.5, 3.5]) {
        for (const down of [0, 20, 60, 89]) {
          field.follow(cameraAt(0, up, 0, aspect, down), true);
          // Under the most there is room for: none was cut off.
          expect(field.drawn.patches).toBeLessThan(GRASS_MAX_PATCHES);
        }
      }
    }
    expect(GRASS_MAX_PATCHES * GRASS_PATCH_TRIANGLES).toBeLessThanOrEqual(
      60_000,
    );
  });

  // Why this test matters: a row of patches left out at the far end is a hard
  // edge across a meadow. The blades have to end before it.
  it("lets the grass end nearer where a view is too wide for it", () => {
    const field = fieldOf([meadow]);
    const reachAt = (aspect: number) => {
      field.follow(cameraAt(0, 1.7, 0, aspect), true);
      return Math.max(...patchesOf(field).map(({ to }) => to));
    };
    expect(reachAt(0.5)).toBe(GRASS_REACH_M);
    expect(reachAt(1.8)).toBeGreaterThan(50);
    expect(reachAt(3.5)).toBeGreaterThan(40);
    expect(reachAt(3.5)).toBeLessThan(50);
  });

  // Why this test matters: a gap between two levels is a ring of bare ground
  // round the walker.
  it("leaves no ring without grass between its levels", () => {
    const field = fieldOf([meadow]);
    field.follow(cameraAt(0, 1.7, 0), true);
    const patches = patchesOf(field);
    for (let y = 3; y < 50; y += 0.5) {
      const around = patches.filter(
        (p) =>
          Math.abs(p.x - 0.1) <= p.side / 2 && Math.abs(p.y - y) <= p.side / 2,
      );
      const isShown = around.some(({ side }) => {
        const level = GRASS_LEVELS.findIndex(({ sideM }) => sideM === side);
        const from = GRASS_LEVELS[level - 1]?.toM ?? 0;
        return y <= GRASS_LEVELS[level]!.toM && y >= from * 0.63;
      });
      expect(isShown, `${y} m ahead`).toBe(true);
    }
  });

  it("stands on the slope of the ground", () => {
    const field = fieldOf([meadow]);
    field.follow(cameraAt(0, 1.7, 0), true);
    for (const { x, up } of patchesOf(field)) {
      expect(up).toBeCloseTo(x * 0.1, 1);
    }
  });

  // Why this test matters: blades on a path are seen at once, and a far patch
  // is 8 m wide: it has to leave out single tufts.
  it("plants no tuft on a path", () => {
    const path = wayOf(2, { highway: "footway" }, [
      [-400, 30],
      [400, 30],
    ]);
    const features = [meadow, path];
    const field = fieldOf(features);
    field.follow(cameraAt(0, 1.7, 0), true);
    const cover = coverOf(features);
    for (const { x, y, side, tufts } of patchesOf(field)) {
      if (side <= 1) continue;
      for (let i = 0; i < 16; i += 1) {
        const at = [
          x - side / 2 + (((i & 3) + 0.5) * side) / 4,
          y - side / 2 + (((i >> 2) + 0.5) * side) / 4,
        ] as const;
        expect((tufts >> i) & 1).toBe(grassAt(cover, ...at) === 0 ? 0 : 1);
      }
    }
  });

  // Why this test matters: in AR, and with the map's paint switched off, there
  // is no green ground, and grass on top of it would be invented.
  it("draws nothing where it is not wanted, and costs no frame there", () => {
    const field = fieldOf([meadow]);
    const camera = cameraAt(0, 1.7, 0);
    field.follow(camera, true);
    expect(field.moves).toBe(true);
    field.follow(camera, false);
    expect([field.mesh.visible, field.moves]).toEqual([false, false]);
    field.follow(cameraAt(0, 200, 0), true);
    expect([field.drawn.triangles, field.moves]).toEqual([0, false]);
    field.show(undefined);
    field.follow(camera, true);
    expect(field.drawn.patches).toBe(0);
  });

  // Why this test matters: the eye is given in the mesh's own frame, and the
  // mesh moves when the page's frame does.
  it("plants the same when the whole scene is moved", () => {
    const field = fieldOf([meadow]);
    field.follow(cameraAt(3, 1.7, 4), true);
    const before = patchesOf(field);
    field.mesh.position.set(1000, 50, -2000);
    field.follow(cameraAt(1003, 51.7, 2004), true);
    expect(patchesOf(field)).toEqual(before);
  });

  // Why this test matters: after a pause the wind must blow on, not jump.
  it("lets the wind go on slowly after a pause", () => {
    const field = fieldOf([meadow]);
    const clock = () => {
      const shader = {
        uniforms: {} as Record<string, THREE.IUniform>,
        vertexShader: THREE.ShaderLib.physical.vertexShader,
        fragmentShader: THREE.ShaderLib.physical.fragmentShader,
      };
      field.mesh.material.onBeforeCompile(shader as never, undefined as never);
      return shader.uniforms["grassTime"]!.value as number;
    };
    field.advance(1000);
    field.advance(1033);
    expect(clock()).toBeCloseTo(0.033);
    field.advance(900_000);
    expect(clock()).toBeCloseTo(0.133);
  });
});
