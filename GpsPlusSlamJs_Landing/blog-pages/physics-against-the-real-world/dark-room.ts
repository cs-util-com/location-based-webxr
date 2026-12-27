// The real room as it looks with the lights off: barely there.

import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshLambertMaterial,
  Scene,
  SphereGeometry,
} from "three";

import { AXES, colorAt, isWall, SOLIDS, type Solid, type Vec3 } from "./room";

function darkColor(solid: Solid, [x, , z]: Vec3): Color {
  if (solid.name === "floor") {
    return new Color(0.042, 0.02, 0.027);
  }
  if (isWall(solid.name)) {
    return new Color(0.032, 0.0165, 0.027);
  }
  const c = new Color(colorAt(solid, x, solid.max[1] - 0.001, z));
  const l = 0.05 + (c.r + c.g + c.b) * 0.02;
  return c.setRGB(l * 1.05 + 0.022, l * 0.62, l * 0.86);
}

let made: Scene | null = null;

/** One scene for all views: they only look at it from different places. */
export function darkRoom(): Scene {
  if (made) {
    return made;
  }
  const scene = (made = new Scene());
  const cube = new BoxGeometry(1, 1, 1);
  const sphere = new SphereGeometry(1, 20, 14);
  for (const solid of SOLIDS) {
    const { min, max, round } = solid;
    const middle = AXES.map((a) => (min[a] + max[a]) / 2) as Vec3;
    const size = AXES.map((a) => max[a] - min[a]) as Vec3;
    const mesh = new Mesh(
      round ? sphere : cube,
      new MeshLambertMaterial({ color: darkColor(solid, middle) }),
    );
    mesh.position.set(...middle);
    mesh.scale.set(...(round?.r ?? size));
    scene.add(mesh);
  }
  const moon = new DirectionalLight(0xd8d4ff, 2.2);
  moon.position.set(3, 4, 5);
  scene.add(new HemisphereLight(0xffffff, 0x8877aa, 2.2), moon);
  return scene;
}
