import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { buildCityTraffic, type CityTraffic } from "../mesh/city-traffic.js";
import { BOX, FRAME, groundOf, wayOf } from "../test-utils/enu-features.js";
import { createTrafficLayer, type TrafficLayer } from "./traffic-layer.js";

/** A street along x with cars that drive and cars that stand. */
const traffic = buildCityTraffic(
  [
    wayOf(1, { highway: "secondary", width: "11", "parking:both": "lane" }, [
      [-400, 0],
      [400, 0],
    ]),
  ],
  { frame: FRAME, groundHeightM: groundOf(() => 0), box: BOX, roadLiftM: 0 },
)!;

function eyeAt(x: number, y: number, z: number, look: THREE.Vector3) {
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 2000);
  camera.position.set(x, y, z);
  camera.lookAt(look);
  return camera;
}
const along = eyeAt(-100, 15, 20, new THREE.Vector3(0, 0, 0));
const upwards = eyeAt(-100, 15, 20, new THREE.Vector3(-100, 500, 21));

const meshes = (layer: TrafficLayer) => layer.object.children as THREE.Mesh[];
const buffer = (layer: TrafficLayer, mesh: number, name: string) =>
  [
    ...(meshes(layer)[mesh]!.geometry.getAttribute(name).array as Float32Array),
  ].slice(0, 400);

function shown(of: CityTraffic | undefined = traffic): TrafficLayer {
  const layer = createTrafficLayer();
  layer.show(of);
  return layer;
}

describe("createTrafficLayer", () => {
  // Why this test matters: it is the bound a phone relies on. However many
  // kinds and cars there are, it is three draws.
  it("draws a street in three calls and within its triangles", () => {
    const layer = shown();
    layer.follow({ camera: along, atMs: 0 });
    const { near, far, moving, triangles, draws } = layer.drawn;
    expect(draws).toBe(3);
    expect(near).toBeGreaterThan(3);
    expect(far).toBeGreaterThan(3);
    expect(moving).toBeGreaterThan(2);
    expect(moving).toBeLessThan(near + far);
    expect(triangles).toBeLessThan(60_000);
  });

  // Why this test matters: moving pictures cost a phone its battery. With no
  // car in the picture, or with a person who wants no movement, none is asked.
  it("asks for frames only while something in the picture moves", () => {
    const layer = shown();
    layer.follow({ camera: along, atMs: 0 });
    expect(layer.moves).toBe(true);
    layer.follow({ camera: upwards, atMs: 30 });
    expect(layer.moves).toBe(false);
    expect(layer.drawn.draws).toBe(0);
    layer.follow({ camera: along, atMs: 60, isStill: true });
    expect(layer.moves).toBe(false);
    const before = buffer(layer, 0, "vehPlace");
    layer.follow({ camera: along, atMs: 5000, isStill: true });
    expect(buffer(layer, 0, "vehPlace")).toEqual(before);
    layer.follow({ camera: along, atMs: 5200 });
    expect(buffer(layer, 0, "vehPlace")).not.toEqual(before);
  });

  // Why this test matters: a parked car with its lamps on, or a street that
  // lies dark at night, is what people see first then.
  it("lights the lamps of what drives, at night only", () => {
    const layer = shown();
    layer.setSun(0, 0.7, 0.7);
    const material = meshes(layer)[2]!.material as THREE.ShaderMaterial;
    expect(material.uniforms["vehNight"]!.value).toBe(0);
    layer.setSun(0, -0.3, 0.95);
    expect(material.uniforms["vehNight"]!.value).toBe(1);
    layer.follow({ camera: along, atMs: 0 });
    const { near, far, moving } = layer.drawn;
    const lit = [0, 1].flatMap((mesh) =>
      buffer(layer, mesh, "vehFirst").filter(
        (_, i) => i % 4 === 3 && i / 4 < (mesh === 0 ? near : far),
      ),
    );
    expect(lit.filter((lamp) => lamp > 0)).toHaveLength(moving);
  });

  // Why this test matters: a link without roads has no street to drive on, and
  // a page that leaves the city must free what it held.
  it("shows nothing without roads or traffic, and frees its buffers", () => {
    const layer = shown();
    layer.follow({ camera: along, atMs: 0, withRoads: false });
    expect(meshes(layer).some(({ visible }) => visible)).toBe(false);
    layer.follow({ camera: along, atMs: 1 });
    expect(layer.drawn.draws).toBe(3);
    layer.show(undefined);
    layer.follow({ camera: along, atMs: 2 });
    expect(layer.drawn.draws).toBe(0);
    let freed = 0;
    for (const { geometry } of meshes(layer)) {
      geometry.addEventListener("dispose", () => (freed += 1));
    }
    const parent = new THREE.Group().add(layer.object);
    layer.dispose();
    expect(freed).toBe(3);
    expect(parent.children).toHaveLength(0);
  });
});
