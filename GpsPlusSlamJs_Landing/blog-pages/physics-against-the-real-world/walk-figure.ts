// One viewpoint, many viewpoints: a phone is walked through the room and the
// cubes it has seen so far stay.

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
} from "three";

import { darkRoom } from "./dark-room";
import { context2d, part } from "./dom";
import { Figure, still } from "./figure";
import { AXES, castRay, type Vec3 } from "./room";
import { RoomView } from "./stage";
import { ease } from "./sweep";
import {
  depthColor,
  depthPicture,
  FOV_X,
  FOV_Y,
  knownAt,
  phoneAt,
  phoneRay,
  type Pose,
  type Recording,
} from "./walk";

const MILK = 0xfff1d6;
const DOTS_X = 30;
const DOTS_Y = 22;
const PICTURE_W = 64;
const PICTURE_H = 48;
/** seconds the phone walks by itself, after a short wait */
const WALK = 7;
const WAIT = 1.6;

const points = (n: number): BufferGeometry =>
  new BufferGeometry().setAttribute(
    "position",
    new BufferAttribute(new Float32Array(n * 3), 3),
  );

const box = (w: number, h: number, d: number, color: number): Mesh =>
  new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color }));

function wordsAt(u: number): string {
  if (u < 0.03) {
    return "One viewpoint. Whatever the furniture hides stays dark.";
  }
  return u < 0.97
    ? "More viewpoints. Parts seen from different angles fill in."
    : "Many viewpoints, one room. What is still dark was never seen.";
}

export class Walk extends Figure {
  private readonly view = new RoomView({ capacity: 3200, behind: darkRoom() });
  private readonly slider: HTMLInputElement;
  private readonly caption: HTMLElement;
  private readonly picture: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private readonly depth = new Float32Array(PICTURE_W * PICTURE_H);
  private readonly phone = new Group().add(
    box(0.34, 0.2, 0.035, MILK),
    box(0.28, 0.14, 0.045, 0xf04a26),
  );
  private readonly cone = new LineSegments(
    points(16),
    new LineBasicMaterial({ color: MILK }),
  );
  private readonly dots = new Points(
    points(DOTS_X * DOTS_Y),
    new PointsMaterial({ color: MILK, size: 4, sizeAttenuation: false }),
  );
  private recording: Recording | null = null;
  /** where on the walk the phone is, 0 to 1 */
  private u = 0;
  /** seconds since the phone started to walk by itself */
  private auto: number | null = null;

  constructor(root: HTMLElement) {
    super(root, part(root, ".stage > canvas"));
    this.slider = part(root, "input");
    this.caption = part(root, "figcaption");
    this.picture = context2d(part(root, ".inset canvas"));
    this.image = this.picture.createImageData(PICTURE_W, PICTURE_H);
    for (const thing of [this.phone, this.cone, this.dots]) {
      thing.frustumCulled = false;
      this.view.scene.add(thing);
    }
    this.listen();
  }

  private listen(): void {
    this.slider.addEventListener("input", () => {
      this.auto = null;
      this.go(this.slider.valueAsNumber / 1000, false);
    });
    // The picture itself can be dragged sideways too.
    let grab: { x: number; u: number } | null = null;
    this.canvas.addEventListener("pointerdown", (e) => {
      this.auto = null;
      grab = { x: e.clientX, u: this.u };
    });
    addEventListener("pointermove", (e) => {
      if (grab) {
        this.go(grab.u + (e.clientX - grab.x) / (this.w * 0.9));
      }
    });
    for (const name of ["pointerup", "pointercancel"]) {
      addEventListener(name, () => (grab = null));
    }
  }

  /** The recording is ready: from now on the walk can be shown. */
  use(recording: Recording): void {
    this.recording = recording;
    for (const i of recording.order) {
      this.view.addCube(recording.grid, i);
    }
    this.go(this.u);
  }

  protected layout(): void {
    const aspect = this.w / this.h;
    const wide = aspect > 1.2;
    this.view.frame(
      wide
        ? { at: [0, 0.75, -0.1], w: 6.2, h: 4.9, pitch: 0.92, yaw: 0.24 }
        : { at: [0, 0.75, -0.1], w: 5.5, h: 4.4, pitch: 0.92, yaw: 0.18 },
      aspect,
    );
    // Leaves room for the depth picture: above, or to the left on wide screens.
    this.view.shift(wide ? 0.13 : 0, wide ? 0 : 0.1, this.w, this.h);
    this.go(this.u);
  }

  protected onFirstSeen(): void {
    if (!still && this.u === 0) {
      this.auto = -WAIT;
    }
  }

  private go(u: number, moveSlider = true): void {
    this.u = Math.min(Math.max(u, 0), 1);
    if (moveSlider) {
      this.slider.value = String(Math.round(this.u * 1000));
    }
    this.slider.setAttribute(
      "aria-valuetext",
      `${Math.round(this.u * 100)} % of the walk`,
    );
    if (!this.recording) {
      return;
    }
    this.view.showFirst(knownAt(this.recording, this.u));
    const pose = phoneAt(this.u);
    this.place(pose);
    this.drawDots(pose);
    this.drawPicture(pose);
    const words = wordsAt(this.u);
    if (this.caption.textContent !== words) {
      this.caption.textContent = words;
    }
    this.touch();
  }

  private place({ p, f, r, up }: Pose): void {
    this.phone.position.set(...p);
    this.phone.lookAt(p[0] - f[0], p[1] - f[1], p[2] - f[2]);
    const signs = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const;
    const corners = signs.map(
      ([x, y]) =>
        AXES.map(
          (k) => p[k] + (f[k] + r[k] * x * FOV_X + up[k] * y * FOV_Y) * 0.62,
        ) as Vec3,
    );
    const ends = corners.flatMap((corner, i) => [
      p,
      corner,
      corner,
      corners[(i + 1) % 4]!,
    ]);
    const position = this.cone.geometry.getAttribute("position");
    ends.forEach((end, i) => position.setXYZ(i, ...end));
    position.needsUpdate = true;
  }

  private drawDots(pose: Pose): void {
    const { p } = pose;
    const position = this.dots.geometry.getAttribute("position");
    let n = 0;
    for (let j = 0; j < DOTS_Y; j++) {
      for (let i = 0; i < DOTS_X; i++) {
        const d = phoneRay(
          pose,
          ((i + 0.5) / DOTS_X) * 2 - 1,
          ((j + 0.5) / DOTS_Y) * 2 - 1,
        );
        const hit = castRay(p, d);
        if (hit) {
          const t = hit.t - 0.05;
          position.setXYZ(
            n++,
            p[0] + d[0] * t,
            p[1] + d[1] * t,
            p[2] + d[2] * t,
          );
        }
      }
    }
    this.dots.geometry.setDrawRange(0, n);
    position.needsUpdate = true;
  }

  private drawPicture(pose: Pose): void {
    depthPicture(pose, PICTURE_W, PICTURE_H, this.depth);
    this.depth.forEach((metres, i) =>
      this.image.data.set([...depthColor(metres), 255], i * 4),
    );
    this.picture.putImageData(this.image, 0, 0);
  }

  protected tick(dt: number): boolean {
    if (this.auto === null) {
      return false;
    }
    if (!this.recording) {
      return true;
    }
    this.auto += dt;
    if (this.auto > 0) {
      this.go(ease(this.auto / WALK));
    }
    if (this.auto >= WALK) {
      this.auto = null;
    }
    return true;
  }

  protected paint(): void {
    this.view.draw(this.ctx);
  }
}
