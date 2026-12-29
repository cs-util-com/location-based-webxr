/**
 * Cuts the drawing of an item where the ground meets it: what is lower is
 * hidden, or faintly there for the creator who has to find it again. It needs
 * no scanned mesh, only how high over its pose the ground stands
 * (`groundM` of its record).
 *
 * One patch for every kind: a vertex's side of the ground follows from its
 * clip position alone, which each shader writes, three.js's own and the
 * kinds' alike.
 *
 * @see ground-cut.ts.md
 */
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import {
  Matrix4,
  Object3D,
  Vector3,
  Vector4,
  type Camera,
  type Material,
} from "three";

import { inheritedScaleOf } from "./placement/place-scale.js";

/** What is under the ground: not drawn (a visitor), or faint (a creator). */
export type UnderGround = "hidden" | "faint";

/** How much of a faint part's own opacity is left. */
const FAINT = 0.3;

/** `dot(this, gl_Position)` is the height over the ground (m). */
type ClipPlane = { readonly value: Vector4 };

/** Everything is over it: the clip position's own `w`. */
const NO_GROUND = new Vector4(0, 0, 0, 1);

/** The patched materials; a material belongs to one item. */
const patched = new WeakMap<Material, ClipPlane>();

/** What a fragment shader writes: its own output in GLSL 3. */
const outputOf = (source: string): string =>
  /^\s*(?:layout\s*\([^)]*\)\s*)?out\s+(?:\w+\s+)?vec4\s+(\w+)\s*;/m.exec(
    source,
  )?.[1] ?? "gl_FragColor";

/** `source` with `head` before it, and `body` run after its `main`. */
function afterMain(source: string, head: string, body: string): string {
  const main = /void\s+main\s*\(\s*(?:void)?\s*\)/;
  if (!main.test(source)) throw new Error("a shader without a main to cut");
  const own = source.replace(main, "void uncutMain()");
  return `${head}\n${own}\nvoid main() {\n  uncutMain();\n  ${body}\n}\n`;
}

function patch(material: Material, under: UnderGround): ClipPlane {
  const plane: ClipPlane = { value: NO_GROUND.clone() };
  const opaque = !material.transparent;
  // An opaque drawing may write any alpha, for nothing reads it until now.
  const body = (out: string): string =>
    under === "hidden"
      ? "if (vOverGroundM < 0.0) discard;"
      : `${opaque ? `${out}.a = 1.0;` : ""} if (vOverGroundM < 0.0) ${out}.a *= ${FAINT.toFixed(2)};`;
  chainShaderPatch(
    material,
    (shader) => {
      shader.uniforms["uGroundClip"] = plane;
      shader.vertexShader = afterMain(
        shader.vertexShader,
        "uniform vec4 uGroundClip;\nvarying float vOverGroundM;",
        "vOverGroundM = dot(uGroundClip, gl_Position);",
      );
      shader.fragmentShader = afterMain(
        shader.fragmentShader,
        "varying float vOverGroundM;",
        body(outputOf(shader.fragmentShader)),
      );
    },
    `ground-${under}${opaque ? "-opaque" : ""}`,
  );
  patched.set(material, plane);
  return plane;
}

const materialsOf = (node: Object3D): readonly Material[] => {
  const { material } = node as { material?: Material | Material[] };
  if (material === undefined) return [];
  return Array.isArray(material) ? material : [material];
};

/**
 * Hangs in the item's own object, and there looks after its drawing each time
 * the scene brings its matrices up to date, so before each frame: a model
 * that loads late and a look that changes its material are cut as well.
 */
class GroundCut extends Object3D {
  groundM: number | null = null;
  readonly #under: UnderGround;
  /** The ground's height in the scene. */
  #y = 0;
  /** The materials turned see-through for their faint part. */
  readonly #seeThrough = new Set<Material>();
  readonly #hooked = new WeakMap<Object3D, Object3D["onBeforeRender"]>();
  readonly #inverse = new Matrix4();

  constructor(under: UnderGround) {
    super();
    this.name = "ground-cut";
    this.#under = under;
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    const item = this.parent;
    if (item === null) return;
    if (this.groundM === null) {
      this.#putBack();
      return;
    }
    const at = new Vector3().setFromMatrixPosition(item.matrixWorld);
    this.#y = at.y + this.groundM * inheritedScaleOf(item);
    item.traverse((node) => {
      const materials = materialsOf(node);
      if (materials.length === 0) return;
      for (const material of materials) this.#cut(material);
      this.#hook(node);
    });
  }

  #cut(material: Material): void {
    if (!patched.has(material)) patch(material, this.#under);
    if (this.#under === "hidden" || material.transparent) return;
    material.transparent = true;
    material.needsUpdate = true;
    this.#seeThrough.add(material);
  }

  #putBack(): void {
    for (const material of this.#seeThrough) {
      material.transparent = false;
      material.needsUpdate = true;
    }
    this.#seeThrough.clear();
  }

  /** The plane is told per draw: only then is the camera known. */
  #hook(node: Object3D): void {
    if (this.#hooked.get(node) === node.onBeforeRender) return;
    const own = node.onBeforeRender.bind(node);
    const hook: Object3D["onBeforeRender"] = (...draw) => {
      own(...draw);
      const [, , camera, , material] = draw;
      this.#aim(patched.get(material), camera);
    };
    node.onBeforeRender = hook;
    this.#hooked.set(node, hook);
  }

  #aim(plane: ClipPlane | undefined, camera: Camera): void {
    if (plane === undefined) return;
    if (this.groundM === null) {
      plane.value.copy(NO_GROUND);
      return;
    }
    // A row vector times the matrix that takes clip positions to the scene.
    plane.value
      .set(0, 1, 0, -this.#y)
      .applyMatrix4(
        this.#inverse
          .multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
          .transpose(),
      );
  }
}

/**
 * Cuts the drawing of `item` (the object that stands at the item's pose)
 * where the ground meets it, `groundM` over that pose in the item's own
 * metres; null: nothing is cut. Again with another height while a finger
 * pushes the item. `under` is settled by the first call.
 */
export function cutAtGround(
  item: Object3D,
  groundM: number | null,
  under: UnderGround,
): void {
  let cut = item.children.find((child) => child instanceof GroundCut);
  if (cut === undefined) {
    if (groundM === null) return;
    cut = new GroundCut(under);
    item.add(cut);
  }
  cut.groundM = groundM;
}
