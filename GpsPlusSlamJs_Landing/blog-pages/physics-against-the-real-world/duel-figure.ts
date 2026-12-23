// Two sofas, one throw: a mesh from every single depth picture on the left,
// cubes on the right. Each ball draws its own path: a scribble and a clean arc.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshLambertMaterial,
} from "three";

import { Beads } from "./beads";
import { onTap, part } from "./dom";
import { Figure, still } from "./figure";
import {
  aim,
  type Contact,
  newBall,
  RADIUS,
  STEP,
  stepBall,
  type Surface,
} from "./physics";
import { CORNERS, RawSurface } from "./raw";
import type { Vec3 } from "./room";
import { solidRoom } from "./solid-room";
import { RoomView, type ShownBall } from "./stage";

/** speed the ball gets per metre the surface jumps up under it */
const JOLT = 48;
/** steps between two depth pictures */
const PICTURE = 16;
/** Seconds after which the scene comes to rest until the next tap. */
const LONG_ENOUGH = 10;
const TOUCH: Contact = { n: [0, 1, 0], depth: 0 };
const FROM: Vec3 = [0.2, 1.7, 1.2];
const THROW = aim(FROM, [-0.05, 0.6, -0.92], 0.6);

/** One of the two sofas with its ball. */
interface Side {
  readonly view: RoomView;
  readonly surface: Surface;
  readonly trail: Beads;
  ball: ShownBall | null;
  last: Vec3;
}

/** A surface of loose triangles that gets new corner points all the time. */
function looseMesh(): Mesh<BufferGeometry, MeshLambertMaterial> {
  const numbers = CORNERS * CORNERS * 18;
  const shape = new BufferGeometry();
  for (const name of ["position", "color"]) {
    shape.setAttribute(name, new BufferAttribute(new Float32Array(numbers), 3));
  }
  const mesh = new Mesh(
    shape,
    new MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  );
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

const side = (view: RoomView, surface: Surface): Side => ({
  view,
  surface,
  trail: new Beads(view.scene, 0xfff1d6, 0.011, 420),
  ball: null,
  last: FROM,
});

export class Duel extends Figure {
  private readonly raw = new RawSurface();
  private readonly mesh = looseMesh();
  private readonly left = side(new RoomView({ capacity: 1 }), this.raw);
  private readonly right: Side;
  private carry = 0;
  private steps = 0;
  /** seconds since the last tap */
  private time = 0;

  constructor(root: HTMLElement) {
    super(root, part(root, "canvas"));
    this.left.view.scene.add(this.mesh);
    const { grid } = solidRoom(0.08, 0.17);
    this.right = side(new RoomView({ capacity: 6000 }), grid);
    this.right.view.setGrid(grid, (i) => {
      const [x, y, z] = grid.center(i);
      return x > -2.1 && x < 1.4 && y < 2 && z < 0.7;
    });
    onTap(this.canvas, () => {
      this.time = 0;
      this.launch();
    });
  }

  private get sides(): readonly [Side, Side] {
    return [this.left, this.right];
  }

  protected layout(): void {
    const aspect = this.w / 2 / this.h;
    const wide = aspect > 0.75;
    for (const { view } of this.sides) {
      view.frame(
        {
          at: [wide ? -0.18 : -0.12, 0.62, -0.9],
          w: wide ? 1.7 : 1.02,
          h: 1.5,
          pitch: 0.42,
          yaw: 0.12,
        },
        aspect,
      );
    }
    const { view } = this.left;
    this.raw.look(view.eye, (u, v) => view.ray(u, v));
    this.paintMesh();
    this.moveMesh();
    if (still) {
      this.launch();
    }
  }

  protected onFirstSeen(): void {
    if (!still) {
      setTimeout(() => this.launch(), 600);
    }
  }

  private launch(): void {
    for (const s of this.sides) {
      s.view.clearBalls();
      s.trail.clear();
      s.ball = s.view.addBall(newBall(FROM, THROW, 0.3, 16));
      s.last = FROM;
    }
    this.carry = 0;
    this.steps = 0;
    if (still) {
      for (let i = 0; i < 4.5 / STEP; i++) {
        this.step();
      }
      this.placeBalls();
      this.moveMesh();
    }
    this.touch();
  }

  private placeBalls(): void {
    for (const { view, ball } of this.sides) {
      if (ball) {
        view.placeBall(ball);
      }
    }
  }

  private step(): void {
    if (this.steps++ % PICTURE === 0) {
      this.shimmer();
    }
    for (const s of this.sides) {
      if (!s.ball) {
        continue;
      }
      stepBall(s.ball, s.surface);
      const { p } = s.ball;
      const { last } = s;
      const way = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
      if (way >= 0.03) {
        s.last = [...p];
        s.trail.add(p);
      }
    }
  }

  /** A new depth picture: where the surface jumps up, it kicks the ball. */
  private shimmer(): void {
    this.raw.refresh();
    const { ball } = this.left;
    if (ball?.hits && this.raw.contact(ball.p, RADIUS, TOUCH)) {
      ball.v[1] = Math.max(ball.v[1], Math.min(TOUCH.depth * JOLT, 1.4));
    }
  }

  private moveMesh(): void {
    const position = this.mesh.geometry.getAttribute("position");
    const corners = this.raw.triangles.flat();
    corners.forEach((k, n) => position.setXYZ(n, ...this.raw.corner(k)));
    this.mesh.geometry.setDrawRange(0, corners.length);
    position.needsUpdate = true;
  }

  private paintMesh(): void {
    const color = this.mesh.geometry.getAttribute("color");
    const c = new Color();
    this.raw.triangles.forEach(([first], n) => {
      c.set(this.raw.colorOf(first));
      for (const k of [0, 1, 2]) {
        color.setXYZ(n * 3 + k, c.r, c.g, c.b);
      }
    });
    color.needsUpdate = true;
  }

  /** It rests once everybody saw the difference, but not with a ball in the air. */
  private isOver({ hits, p }: ShownBall): boolean {
    return this.time > LONG_ENOUGH && hits > 0 && p[1] > 0.3 && p[1] < 0.8;
  }

  protected tick(dt: number): boolean {
    const trembling = this.left.ball;
    if (still || !trembling || this.isOver(trembling)) {
      return false;
    }
    this.time += dt;
    for (this.carry += dt; this.carry >= STEP; this.carry -= STEP) {
      this.step();
    }
    this.moveMesh();
    this.placeBalls();
    // Kicked off the sofa in the end: both start again.
    if (trembling.p[1] < -3) {
      this.launch();
    }
    return true;
  }

  protected paint(): void {
    const { width, height } = this.canvas;
    const half = Math.floor(width / 2);
    this.left.view.draw(this.ctx, { x: 0, w: half });
    this.right.view.draw(this.ctx, { x: width - half, w: half });
    this.ctx.fillStyle = "#245f60";
    this.ctx.fillRect(half - 3 * this.density, 0, 6 * this.density, height);
  }
}
