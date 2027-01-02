import { createGroundPaintUniforms } from "gps-plus-slam-app-framework/visualization/ground-paint";
import {
  buildGrassCover,
  enuFrameAt,
  GROUND_CLASS_NAMES,
  type GroundTint,
} from "osm-h3";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { CITY_SHADOW_LAYERS } from "./city-shadows.js";
import { GrassView } from "./grass-view.js";

const frame = enuFrameAt({ lat: 50, lng: 7 });
const square = [
  [-90, -90],
  [90, -90],
  [90, 90],
  [-90, 90],
  [-90, -90],
].map(([x, y]) => frame.toLatLng({ x: x!, y: y! }));
const coverOf = (landuse: string) =>
  buildGrassCover(
    [{ type: "way", id: 1, tags: { landuse }, geometry: square }],
    { frame, box: { minX: -100, minY: -100, maxX: 100, maxY: 100 } },
  );

const GRASS = GROUND_CLASS_NAMES.indexOf("grass") + 1;
const WATER = GROUND_CLASS_NAMES.indexOf("water") + 1;

/** One class everywhere within 100 m, in two looks. */
const tintOf = (value: number): GroundTint => {
  const look = (grass: number) =>
    Array.from({ length: 44 }, (_, i) => (i === GRASS ? grass : 0x101010));
  return {
    width: 1,
    height: 1,
    texelM: 200,
    originX: -100,
    originY: -100,
    classes: Uint8Array.of(value),
    palette: look(0xff0000),
    lookPalettes: [look(0xff0000), look(0x0000ff)],
    shares: {},
    skipped: 0,
  };
};

const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 1000);
camera.position.set(0, 1.7, 0);

const viewOf = (isStill = false) =>
  new GrassView(new THREE.Group(), createGroundPaintUniforms(), isStill);

const colourOf = (view: GrassView) => {
  const mesh = view.object as THREE.Mesh;
  const paint = mesh.geometry.getAttribute("grassPaint");
  return [paint.getX(0), paint.getY(0), paint.getZ(0)].map(
    (v) => Math.round(v * 100) / 100,
  );
};

describe("GrassView", () => {
  // Why this test matters: a blade's root has the colour of its ground. In
  // another one every tuft stands out, and the last of them draw a ring.
  it("grows in the colour of the ground, at every time of day", () => {
    const view = viewOf();
    view.setTint(tintOf(GRASS));
    view.show(coverOf("grass"), undefined);
    view.follow(camera, true, 0x00ff00, 0);
    expect(colourOf(view)).toEqual([1, 0, 0]);
    view.setLookWeights([0.5, 0.5]);
    view.follow(camera, true, 0x00ff00, 0);
    expect(colourOf(view)).toEqual([0.5, 0, 0.5]);
  });

  // Why this test matters: the paint is coarser than the grass, so along a
  // shore a lawn's last metre lies on a texel of water. No blade is blue.
  it("keeps its own colour where the coarse paint names another use", () => {
    const view = viewOf();
    view.setTint(tintOf(WATER));
    view.show(coverOf("grass"), undefined);
    view.follow(camera, true, 0x00ff00, 0);
    expect(colourOf(view)).toEqual([1, 0, 0]);
  });

  it("takes the plain ground's colour while there is no paint", () => {
    const view = viewOf();
    view.show(coverOf("grass"), undefined);
    view.follow(camera, true, 0x00ff00, 0);
    expect(colourOf(view)).toEqual([0, 1, 0]);
  });

  // Why this test matters: a frame asked for is battery, so only grass that
  // moves and is seen may ask, and never where less motion is wanted.
  it("asks for frames only while blades move in view", () => {
    for (const isStill of [false, true]) {
      const view = viewOf(isStill);
      view.show(coverOf("grass"), undefined);
      view.follow(camera, true, 0, 0);
      expect(view.drawn.triangles).toBeGreaterThan(0);
      expect(view.wantsFrame()).toBe(!isStill);
      view.follow(camera, false, 0, 0);
      expect(view.wantsFrame()).toBe(false);
    }
  });

  // Why this test matters: blades that no shadow reaches glow in the shade of
  // a house. The table of the shadows decides by the object's layer.
  it("is shaded as the ground is", () => {
    const layer = CITY_SHADOW_LAYERS.layerOf(viewOf().object);
    expect(CITY_SHADOW_LAYERS.rows[layer!]!.city).toEqual({
      cast: false,
      receive: true,
    });
  });

  it("leaves the scene when it is disposed of", () => {
    const view = viewOf();
    expect(view.object.parent).not.toBeNull();
    view.dispose();
    expect(view.object.parent).toBeNull();
  });
});
