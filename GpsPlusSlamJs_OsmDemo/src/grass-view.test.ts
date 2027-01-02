import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GrassCover, GroundTint } from "osm-h3";

import { GrassView } from "./grass-view.js";

const TINT = {
  palette: Array.from({ length: 64 }, () => 0x608030),
} as unknown as GroundTint;

/** Meadow for 100 m round the origin: slot 5 with room all round. */
const MEADOW: GrassCover = {
  data: new Uint8Array(200 * 200).fill(0xf5),
  side: 200,
  originX: -100,
  originY: -100,
};

const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 2, 0);
camera.updateMatrixWorld(true);

const viewOf = (isStill: boolean): GrassView => {
  const view = new GrassView(new THREE.Group(), isStill);
  view.setTint(TINT);
  view.show(MEADOW, { x: 0, y: 0, up: 0 });
  return view;
};
const clockOf = (view: GrassView): number =>
  view.field.uniforms.grassTime.value;

describe("GrassView", () => {
  // Why this test matters: blades in no colour are black; they wait for the
  // paint of the ground, which comes with another reply.
  it("draws nothing before the ground has its paint", () => {
    const view = new GrassView(new THREE.Group(), false);
    view.show(MEADOW, { x: 0, y: 0, up: 0 });
    view.follow(camera, true, 0);
    expect(view.field.mesh.visible).toBe(false);
    view.setTint(TINT);
    view.follow(camera, true, 16);
    expect(view.field.mesh.visible).toBe(true);
    view.dispose();
  });

  // Why this test matters: a page that rested for a minute would show every
  // blade jump to where the wind is then.
  it("goes on with the wind where it stopped", () => {
    const view = viewOf(false);
    view.follow(camera, true, 1000);
    view.follow(camera, true, 1050);
    expect(clockOf(view)).toBeCloseTo(0.05);
    view.follow(camera, true, 61_050);
    expect(clockOf(view)).toBeCloseTo(0.15);
    view.dispose();
  });

  // Why this test matters: who asked their device for less motion gets the
  // grass, but no wind in it and no frames for it.
  it("stands still for a visitor who asked for less motion", () => {
    const view = viewOf(true);
    view.follow(camera, true, 0);
    view.follow(camera, true, 50);
    expect(clockOf(view)).toBe(0);
    expect(view.field.mesh.visible).toBe(true);
    expect(view.moves).toBe(false);
    view.dispose();
  });

  // Why this test matters: two links to places a street apart set two origins,
  // and both must find the same tuft at the same spot.
  it("counts the tufts from the Earth and not from the link", () => {
    const view = viewOf(false);
    const offsetAt = (lat: number, lng: number): number => {
      view.setOrigin({ lat, lng });
      return view.field.uniforms.grassOffset.value.y;
    };
    const north = offsetAt(46.981, 7.78) - offsetAt(46.98, 7.78);
    // A thousandth of a degree is 111 m; whole periods may lie in between.
    expect(Math.abs(north)).toBeGreaterThan(110.5);
    expect(offsetAt(46.98, 7.79)).toBe(offsetAt(46.98, 7.78));
    view.dispose();
  });
});
