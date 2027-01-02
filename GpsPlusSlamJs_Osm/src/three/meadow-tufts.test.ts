import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { groundTintValue } from "../mesh/ground-tint.js";
import { buildMeadowTufts } from "../mesh/meadow-tufts.js";
import { BOX, FRAME, rectOf } from "../test-utils/enu-features.js";
import {
  MAX_NEAR_TUFTS,
  MAX_PLAIN_TUFTS,
  MeadowTuftView,
  TUFT_PLAIN_M,
  TUFT_REACH_M,
} from "./meadow-tufts.js";

const built = buildMeadowTufts([rectOf(1, { landuse: "meadow" }, [900, 900])], {
  frame: FRAME,
  box: BOX,
  centre: { x: 0, y: 0 },
});

const eyeAt = (x = 0, z = 0, turn = 0): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(x, 1.7, z);
  camera.rotation.y = turn;
  return camera;
};
const grey = (_: number, to: THREE.Color) => void to.set(0x808080);

const shown = (camera = eyeAt(), parent = new THREE.Group()) => {
  const view = new MeadowTuftView(parent);
  view.show(built);
  view.follow(camera, true, grey, 0);
  return view;
};

type Draw = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
const draws = (view: MeadowTuftView) => view.object.children as Draw[];
/** Where the tufts of a draw stand, in the frame of the view. */
const placesOf = ({ geometry }: Draw): THREE.Vector3[] =>
  Array.from({ length: geometry.instanceCount }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(
      geometry.getAttribute("tuftPlace") as THREE.BufferAttribute,
      i,
    ),
  );

/** The hook of the material run on three's own shader, as the renderer does. */
const compiled = (view: MeadowTuftView) => {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  draws(view)[0]!.material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    {} as THREE.WebGLRenderer,
  );
  return shader;
};

describe("MeadowTuftView", () => {
  // WHY THIS TEST MATTERS: the plain form costs a third of the triangles. Drawn
  // close by it looks poor, and the full one far away is wasted.
  it("draws the full form close by, the plain one beyond, and nothing far", () => {
    const view = shown();
    const [near, plain] = draws(view).map((draw) =>
      placesOf(draw).map((p) => p.distanceTo(eyeAt().position)),
    );
    expect(near!.length).toBeGreaterThan(20);
    expect(plain!.length).toBeGreaterThan(near!.length);
    expect(Math.max(...near!)).toBeLessThan(TUFT_PLAIN_M + 3);
    expect(Math.min(...plain!)).toBeGreaterThan(TUFT_PLAIN_M);
    expect(Math.max(...plain!)).toBeLessThan(TUFT_REACH_M + 3);
  });

  // WHY THIS TEST MATTERS: what is behind the eye is most of it, and a phone
  // would pay for each of its corners.
  it("draws what is in the picture, and chooses again after a turn", () => {
    const view = shown();
    const ahead = () =>
      draws(view)
        .flatMap(placesOf)
        .map(({ z }) => z);
    expect(Math.max(...ahead())).toBeLessThan(15);
    view.follow(eyeAt(0, 0, Math.PI), true, grey, 0);
    expect(Math.min(...ahead())).toBeGreaterThan(-15);
  });

  // WHY THIS TEST MATTERS: a choice reads thousands of tufts. Made in every
  // frame of a slow pan it would cost the frame.
  it("keeps its choice until the camera has moved two metres", () => {
    const view = shown();
    const place = draws(view)[0]!.geometry.getAttribute("tuftPlace");
    const before = (place as THREE.BufferAttribute).version;
    view.follow(eyeAt(1.5), true, grey, 1);
    expect((place as THREE.BufferAttribute).version).toBe(before);
    view.follow(eyeAt(2.5), true, grey, 2);
    expect((place as THREE.BufferAttribute).version).toBe(before + 1);
  });

  // WHY THIS TEST MATTERS: this is the promise to a phone. A meadow with a tuft
  // in every cell must not draw more than that either.
  it("never draws more than 60,000 triangles in two draws", () => {
    const tufts = new Uint8Array(20_000 * 8);
    for (let i = 0; i < tufts.length; i += 8) {
      tufts.set([(i / 8) % 256, (i / 320) % 256, 0, 0, 1, 255, 0, 1], i);
    }
    const view = new MeadowTuftView(new THREE.Group());
    view.show({
      tufts,
      blocks: Float32Array.from([
        -16, 0, 16, 0, 0, 10_000, -16, 0, -40, 0, 10_000, 10_000,
      ]),
    });
    view.follow(eyeAt(), true, grey, 0);
    expect(view.drawn).toMatchObject({
      near: MAX_NEAR_TUFTS,
      plain: MAX_PLAIN_TUFTS,
    });
    expect(view.drawn.triangles).toBeLessThanOrEqual(60_000);
    expect(view.object.children).toHaveLength(2);
  });

  // WHY THIS TEST MATTERS: in AR and on the height ramp there is no painted
  // ground, and grass would stand on a real street.
  it("draws nothing without the ground, and nothing when none was built", () => {
    const view = shown();
    view.follow(eyeAt(), false, grey, 0);
    expect(view.object.visible).toBe(false);
    expect(view.drawn.triangles).toBe(0);
    view.show(undefined);
    view.follow(eyeAt(), true, grey, 0);
    expect(view.object.visible).toBe(false);
  });

  // WHY THIS TEST MATTERS: the scene gets another origin while the user walks.
  // Tufts that stay behind stand on roads.
  it("moves with the frame, and is chosen where the camera is in it", () => {
    const view = new MeadowTuftView(new THREE.Group());
    view.show(built, { x: 500, y: 40, up: 3 });
    expect(view.object.position.toArray()).toEqual([500, 3, -40]);
    view.follow(eyeAt(500, -40), true, grey, 0);
    for (const { x, z } of placesOf(draws(view)[0]!)) {
      expect(Math.hypot(x, z)).toBeLessThan(TUFT_PLAIN_M + 3);
    }
    expect(view.drawn.near).toBeGreaterThan(20);
  });

  // WHY THIS TEST MATTERS: a part of the shader that three.js renamed would
  // throw in every frame, and one it does not declare draws no tuft at all: a
  // geometry without normals is shaded flat, and flat has no `vNormal`.
  it("patches the shader of today, without the normals it does not have", () => {
    const view = shown();
    const { vertexShader, fragmentShader, uniforms } = compiled(view);
    expect(vertexShader).toContain("transformed = tuftPlace + tuftAt;");
    expect(fragmentShader).toContain("diffuseColor.rgb *= vTuftColour;");
    expect(draws(view)[0]!.geometry.hasAttribute("normal")).toBe(false);
    expect(fragmentShader).not.toContain("vNormal");
    expect(uniforms["tuftGround"]).toBeDefined();
  });

  // WHY THIS TEST MATTERS: a tuft sinks into the ground in the ground's colour.
  // With the colour of another hour it would end in a visible ring.
  it("takes the colour of the ground of now, and the wind's clock", () => {
    const view = shown();
    const { uniforms } = compiled(view);
    const park = groundTintValue("park");
    const colour = (value: number, to: THREE.Color) =>
      void to.setRGB(value === park ? 0.25 : 0, 0.5, 0);
    view.follow(eyeAt(), true, colour, 12.5);
    const ground = uniforms["tuftGround"]!.value as THREE.Color[];
    expect(ground[park]!.toArray()).toEqual([0.25, 0.5, 0]);
    expect(ground[0]!.toArray()).toEqual([0, 0.5, 0]);
    expect(uniforms["tuftTime"]!.value).toBe(12.5);
  });

  // WHY THIS TEST MATTERS: a click on the lawn orders the agent there, and the
  // buffers of a closed view stay on the card until someone frees them.
  it("is not picked, and frees what it holds", () => {
    const parent = new THREE.Group();
    const view = shown(eyeAt(), parent);
    parent.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(0, 5, -5),
      new THREE.Vector3(0, -1, 0),
    );
    expect(ray.intersectObject(parent, true)).toHaveLength(0);
    const freed: string[] = [];
    for (const { geometry, material } of draws(view)) {
      geometry.addEventListener("dispose", () => freed.push("geometry"));
      material.addEventListener("dispose", () => freed.push("material"));
    }
    view.dispose();
    expect(freed.filter((what) => what === "geometry")).toHaveLength(2);
    expect(freed).toContain("material");
    expect(parent.children).toHaveLength(0);
  });
});
