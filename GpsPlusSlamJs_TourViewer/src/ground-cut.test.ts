/**
 * Why these tests matter: the cut is the only thing that makes an item look
 * as if it stood in the ground, and it is worked out from the clip position
 * alone. A plane that is a little off cuts into items or lets them hover, on
 * every phone that opens the tour. The pixels are the browser specs'.
 */
import fc from "fast-check";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  ShaderMaterial,
  Vector4,
  type Material,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";

import { cutAtGround } from "./ground-cut.js";
import { drawInherited } from "./placement/place-scale.js";

const camera = new PerspectiveCamera(60, 0.5, 0.01, 1000);
camera.position.set(2, 401.6, -3);
camera.lookAt(5, 400, 1);
camera.updateMatrixWorld();

/** An item at `y` in a group that stands turned somewhere else. */
function item(y: number) {
  const scene = new Group();
  const root = new Group();
  root.position.set(4, 400, 1);
  root.rotation.y = 1.1;
  const object = new Group();
  object.position.set(1, y, 0.5);
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  object.add(mesh);
  root.add(object);
  scene.add(root);
  return { scene, root, object, mesh };
}

/** What three.js does with a mesh before it draws it: the shader as it is
 *  compiled, and the plane as it is told. */
function drawn(scene: Object3D, mesh: Mesh) {
  scene.updateMatrixWorld();
  const material = mesh.material as Material;
  const shader = {
    uniforms: {} as Record<string, { value: Vector4 }>,
    vertexShader: "varying vec2 vUv;\nvoid main() { gl_Position = vec4(1.0); }",
    fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
  };
  material.onBeforeCompile(shader as never, {} as WebGLRenderer);
  mesh.onBeforeRender(
    ...([
      {},
      scene,
      camera,
      mesh.geometry,
      material,
      null,
    ] as never as Parameters<Mesh["onBeforeRender"]>),
  );
  const plane = shader.uniforms["uGroundClip"]?.value;
  return {
    shader,
    /** The height over the ground that the shader works out. */
    over: (x: number, y: number, z: number) =>
      plane!.dot(
        new Vector4(x, y, z, 1)
          .applyMatrix4(camera.matrixWorldInverse)
          .applyMatrix4(camera.projectionMatrix),
      ),
  };
}

describe("the cut at the ground", () => {
  it("knows from the clip position how high over the ground a point is", () => {
    const m = (min: number, max: number) =>
      fc.double({ min, max, noNaN: true });
    fc.assert(
      fc.property(
        m(-3, 3),
        m(-2, 2),
        fc.constantFrom(1, 2.5),
        fc.tuple(m(-20, 20), m(-5, 5), m(-20, 20)),
        (y, groundM, scale, [dx, dy, dz]) => {
          const { scene, object, mesh } = item(y);
          drawInherited(object, scale);
          cutAtGround(object, groundM, "hidden");
          const { over } = drawn(scene, mesh);
          const groundY = 400 + y + groundM * scale;
          expect(over(4 + dx, groundY + dy, 1 + dz)).toBeCloseTo(dy, 6);
        },
      ),
    );
  });

  // Why: a finger pushes the item on, frame by frame, and pulls it out again.
  it("goes along with the item and the height it is told, and ends with none", () => {
    const { scene, root, object, mesh } = item(0);
    cutAtGround(object, 0.3, "faint");
    root.position.y = 410;
    expect(drawn(scene, mesh).over(0, 410.3, 0)).toBeCloseTo(0, 6);
    cutAtGround(object, 0.5, "faint");
    expect(drawn(scene, mesh).over(0, 410.5, 0)).toBeCloseTo(0, 6);
    expect(mesh.material.transparent).toBe(true);
    cutAtGround(object, null, "faint");
    expect(drawn(scene, mesh).over(6, 300, 2)).toBeGreaterThan(0);
    expect(mesh.material.transparent).toBe(false);
    expect(object.children.filter((c) => c.name === "ground-cut")).toHaveLength(
      1,
    );
  });

  // Why: a shader that writes GLSL 3 has an output of its own, and no
  // `gl_FragColor`: it would not compile, and the item be gone.
  it("makes the output faint that the shader has", () => {
    const { scene, object, mesh } = item(0);
    cutAtGround(object, 0.3, "faint");
    scene.updateMatrixWorld();
    const told = (fragmentShader: string): string => {
      const shader = {
        ...{ uniforms: {}, vertexShader: "void main() {}", fragmentShader },
      };
      (mesh.material as Material).onBeforeCompile(
        shader as never,
        {} as WebGLRenderer,
      );
      return shader.fragmentShader;
    };
    const own = told("out highp vec4 fragColor;\nvoid main() {}");
    expect(own).toContain("fragColor.a *= 0.30");
    expect(own).not.toContain("gl_FragColor");
    expect(told("void main() {}")).toContain("gl_FragColor.a *= 0.30");
  });

  // Why: most items stand on the ground. Not one of them may lose a pixel, or
  // be compiled anew, for those that do not.
  it("leaves an item alone that is in no ground", () => {
    const { scene, object, mesh } = item(0);
    const own = mesh.onBeforeRender;
    cutAtGround(object, null, "hidden");
    scene.updateMatrixWorld();
    expect(object.children).toEqual([mesh]);
    expect(mesh.onBeforeRender).toBe(own);
  });

  // Why: a model's file arrives seconds later, and a look changes its
  // material (a model's glass). What is not cut hangs whole over the ground.
  it("cuts what joins the item later, and keeps what a mesh does before it is drawn", () => {
    const { scene, object } = item(0);
    cutAtGround(object, 0.2, "hidden");
    scene.updateMatrixWorld();
    const glass = new ShaderMaterial({ transparent: true });
    const late: Mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    let told = 0;
    late.onBeforeRender = () => {
      told += 1;
    };
    object.add(late);
    expect(drawn(scene, late).over(0, 400.2, 0)).toBeCloseTo(0, 6);
    late.material = glass;
    expect(drawn(scene, late).over(0, 400.2, 0)).toBeCloseTo(0, 6);
    expect(told).toBe(2);
  });

  it("hides what is under the ground, or leaves it faint, after the shader's own work", () => {
    const visitor = item(0);
    cutAtGround(visitor.object, 0.2, "hidden");
    const { fragmentShader } = drawn(visitor.scene, visitor.mesh).shader;
    expect(fragmentShader).toMatch(/uncutMain\(\);\s*if \(.*< 0\.0\) discard;/);
    expect(visitor.mesh.material.transparent).toBe(false);
    const creator = item(0);
    cutAtGround(creator.object, 0.2, "faint");
    const { shader } = drawn(creator.scene, creator.mesh);
    // An opaque drawing's alpha was never read: it is put right first.
    expect(shader.fragmentShader).toMatch(
      /gl_FragColor\.a = 1\.0;.*\*= 0\.30;/,
    );
    expect(shader.vertexShader.match(/void main\s*\(/g)).toHaveLength(1);
  });

  // Why: two materials that share a program would both be cut, or neither.
  it("gives a cut material a program of its own", () => {
    const [cut, whole] = [item(0), item(0)];
    cutAtGround(cut.object, 0.2, "hidden");
    cut.scene.updateMatrixWorld();
    expect(cut.mesh.material.customProgramCacheKey()).not.toBe(
      whole.mesh.material.customProgramCacheKey(),
    );
  });
});
