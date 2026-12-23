// Drawing. One WebGL renderer serves every scene of the page: a scene is drawn,
// then copied into its own plain canvas, so it keeps its last picture while
// another one is on screen.

import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";

import { context2d } from "./dom";
import { type Ball, type Grid, RADIUS } from "./physics";
import type { Vec3 } from "./room";
import { popIn } from "./sweep";

const NIGHT = 0x24151b;

let renderer: WebGLRenderer | null = null;
let bufferW = 0;
let bufferH = 0;

/**
 * @param onLost called when the browser takes the drawing context away
 * @throws when the browser has no WebGL2
 */
export function startRenderer(onLost: () => void): void {
  renderer = new WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.autoClear = false;
  renderer.setPixelRatio(1);
  renderer.domElement.addEventListener("webglcontextlost", onLost);
}

/** Cubes whose edges are shaded as if they were sanded round. */
function cubeMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCube;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvCube = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCube;")
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        vec3 bend = sign(vCube) * smoothstep(vec3(0.36), vec3(0.5), abs(vCube));
        normal = normalize(normal + mat3(viewMatrix) * bend * 0.75);`,
      );
  };
  return material;
}

function ballTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const g = context2d(canvas);
  g.fillStyle = "#f04a26";
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = "#fff1d6";
  g.fillRect(0, 25, 128, 14);
  g.fillStyle = "#24151b";
  g.fillRect(0, 30, 128, 4);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

let ballParts: { shape: SphereGeometry; look: MeshLambertMaterial } | null =
  null;

function ballMesh(): Mesh {
  ballParts ??= {
    shape: new SphereGeometry(RADIUS, 28, 18),
    look: new MeshLambertMaterial({
      map: ballTexture(),
      emissive: 0x5a1408,
      emissiveIntensity: 0.55,
    }),
  };
  return new Mesh(ballParts.shape, ballParts.look);
}

/** A ball with its picture. */
export interface ShownBall extends Ball {
  readonly mesh: Mesh;
  /** where it was drawn last, for its rolling */
  last: Vec3;
}

/** What the camera shows: `w` by `h` metres around `at`. */
interface Frame {
  readonly at: Vec3;
  readonly w: number;
  readonly h: number;
  readonly pitch: number;
  readonly yaw?: number;
}

const FIELD = 30; // degrees

const M = new Matrix4();
const Q = new Quaternion();
const UPRIGHT = new Quaternion();
const V = new Vector3();
const K = new Vector3();
const COL = new Color();

interface RoomViewOptions {
  /** most cubes it can show */
  readonly capacity: number;
  /** drawn behind the cubes, such as the dark room */
  readonly behind?: Scene;
}

export class RoomView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FIELD, 1, 0.5, 40);
  balls: ShownBall[] = [];
  private readonly behind: Scene | undefined;
  private readonly capacity: number;
  private readonly cubes: InstancedMesh;
  private cell = 0.16;
  private count = 0;
  /** grid indices that are on show */
  private readonly shown = new Set<number>();
  /** cubes that still pop up: 0 to 1, below 0 while they wait */
  private readonly moving = new Map<number, number>();
  private readonly pos: Vec3[] = [];

  constructor({ capacity, behind }: RoomViewOptions) {
    this.behind = behind;
    this.capacity = capacity;
    this.cubes = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      cubeMaterial(),
      capacity,
    );
    this.cubes.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cubes.setColorAt(0, COL.set(0xffffff));
    this.cubes.count = 0;
    this.cubes.frustumCulled = false;
    this.cubes.castShadow = true;
    this.cubes.receiveShadow = true;
    this.scene.add(
      this.cubes,
      new HemisphereLight(0xfff0dd, 0x6a3d55, 1.75),
      new AmbientLight(0xffd9b8, 0.35),
    );

    const sun = new DirectionalLight(0xffe2b0, 2.5);
    sun.position.set(-2.6, 6.2, 4.6);
    sun.target.position.set(0, 0.4, -0.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, {
      left: -3.4,
      right: 3.4,
      top: 3,
      bottom: -3,
      near: 1,
      far: 13,
    });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun, sun.target);
  }

  private write(k: number, size: number): void {
    V.fromArray(this.pos[k]!);
    K.setScalar(Math.max(size * this.cell * 0.965, 1e-4));
    this.cubes.setMatrixAt(k, M.compose(V, UPRIGHT, K));
    this.cubes.instanceMatrix.needsUpdate = true;
  }

  /** Shows a cube of the grid; with a `delay` in seconds it pops up. */
  addCube(grid: Grid, i: number, delay?: number): void {
    if (this.shown.has(i) || this.count >= this.capacity) {
      return;
    }
    const k = this.count++;
    this.cell = grid.cell;
    this.shown.add(i);
    this.pos[k] = grid.center(i);
    // Neighbours differ by a shade, so that single cubes stay visible.
    const wobble = 0.94 + ((Math.imul(i, 2654435761) >>> 24) / 255) * 0.12;
    this.cubes.setColorAt(k, COL.set(grid.color[i]!).multiplyScalar(wobble));
    this.cubes.instanceColor!.needsUpdate = true;
    this.cubes.count = this.count;
    if (delay === undefined) {
      this.write(k, 1);
    } else {
      this.write(k, 0);
      this.moving.set(k, -delay);
    }
  }

  /** Shows only the first `n` cubes that were added. */
  showFirst(n: number): void {
    this.cubes.count = Math.min(n, this.count);
  }

  clearCubes(): void {
    this.count = 0;
    this.cubes.count = 0;
    this.shown.clear();
    this.moving.clear();
  }

  /** Shows a whole grid at once. */
  setGrid(grid: Grid, keep: (i: number) => boolean = () => true): void {
    this.clearCubes();
    for (const [i, solid] of grid.solid.entries()) {
      if (solid && keep(i)) {
        this.addCube(grid, i);
      }
    }
  }

  /** Moves the pop-in on; true while something still moves. */
  animate(dt: number): boolean {
    for (const [k, before] of this.moving) {
      const now = before + dt / 0.32;
      this.write(k, popIn(now));
      if (now >= 1) {
        this.moving.delete(k);
      } else {
        this.moving.set(k, now);
      }
    }
    return this.moving.size > 0;
  }

  addBall(ball: Ball): ShownBall {
    const mesh = ballMesh();
    mesh.castShadow = true;
    mesh.quaternion.set(0.3, 0.2, 0.5, 0.78).normalize();
    this.scene.add(mesh);
    const shown: ShownBall = Object.assign(ball, {
      mesh,
      last: [...ball.p] as Vec3,
    });
    this.balls.push(shown);
    this.placeBall(shown);
    return shown;
  }

  removeBall(ball: ShownBall): void {
    this.scene.remove(ball.mesh);
    this.balls = this.balls.filter((other) => other !== ball);
  }

  clearBalls(): void {
    for (const ball of this.balls) {
      this.removeBall(ball);
    }
  }

  placeBall(ball: ShownBall): void {
    const { p, last, mesh } = ball;
    V.set(p[0] - last[0], 0, p[2] - last[2]);
    const d = V.length();
    if (d > 1e-5) {
      Q.setFromAxisAngle(K.set(V.z / d, 0, -V.x / d), d / RADIUS);
      mesh.quaternion.premultiply(Q);
    }
    mesh.position.set(...p);
    ball.last = [...p];
  }

  /** Points the camera so that the area fills the canvas, whatever its shape. */
  frame({ at, w, h, pitch, yaw = 0 }: Frame, aspect: number): void {
    const { camera } = this;
    const t = Math.tan((FIELD * Math.PI) / 360);
    const d = Math.max(h / 2 / t, w / 2 / (t * aspect));
    camera.clearViewOffset();
    camera.aspect = aspect;
    camera.position.set(
      at[0] + d * Math.sin(yaw) * Math.cos(pitch),
      at[1] + d * Math.sin(pitch),
      at[2] + d * Math.cos(yaw) * Math.cos(pitch),
    );
    camera.lookAt(...at);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** Moves the picture inside the canvas, as a share of its size. */
  shift(x: number, y: number, w: number, h: number): void {
    this.camera.setViewOffset(w, h, -x * w, -y * h, w, h);
  }

  /** Where a point of the room is in a picture of `w` by `h`. */
  project(p: Vec3, w = 1, h = 1): [number, number] {
    V.set(...p).project(this.camera);
    return [((V.x + 1) / 2) * w, ((1 - V.y) / 2) * h];
  }

  /** Direction from the camera through a point of the picture (0 to 1). */
  ray(u: number, v: number): Vec3 {
    V.set(u * 2 - 1, 1 - v * 2, 0.5)
      .unproject(this.camera)
      .sub(this.camera.position)
      .normalize();
    return [V.x, V.y, V.z];
  }

  get eye(): Vec3 {
    const { x, y, z } = this.camera.position;
    return [x, y, z];
  }

  /** Draws into a canvas, or into the part of it from `x` on, `w` wide. */
  draw(
    ctx: CanvasRenderingContext2D,
    { x, w }: { x: number; w: number } = { x: 0, w: ctx.canvas.width },
  ): void {
    if (!renderer) {
      return;
    }
    const h = ctx.canvas.height;
    if (w > bufferW || h > bufferH) {
      bufferW = Math.max(w, bufferW);
      bufferH = Math.max(h, bufferH);
      renderer.setSize(bufferW, bufferH, false);
    }
    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.setScissorTest(true);
    renderer.setClearColor(NIGHT, 1);
    renderer.clear();
    if (this.behind) {
      renderer.render(this.behind, this.camera);
      renderer.clearDepth();
    }
    renderer.render(this.scene, this.camera);
    ctx.drawImage(renderer.domElement, 0, bufferH - h, w, h, x, 0, w, h);
  }
}
