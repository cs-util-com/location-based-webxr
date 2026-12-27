// The first stage: a dark room. Sweeping collects depth readings into cubes, a
// tap throws a ball. The ball knows only the cubes.

import { darkRoom } from "./dark-room";
import { isPlain, part } from "./dom";
import { Figure, still } from "./figure";
import type { PageBalls } from "./page-balls";
import { aim, bump, newBall, roomGrid, STEP, stepBall } from "./physics";
import { castRay, seeded, solidAt, type Vec3 } from "./room";
import { frameScan, knownShare, readAround, visibleCubes } from "./scan-camera";
import { bounceWords, throughWords } from "./scan-words";
import { RoomView, type ShownBall } from "./stage";
import { ease, finderSize, type Reading, readingsBetween } from "./sweep";

type Point = [number, number];

const CELL = 0.16;
/** seconds until a fresh cube is solid */
const SETTLE = 0.28;
const MOST_BALLS = 14;
const KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-0.035, 0],
  ArrowRight: [0.035, 0],
  ArrowUp: [0, -0.045],
  ArrowDown: [0, 0.045],
};
/** percent of the visible cubes that count as all of them */
const COMPLETE = 97;
/** seconds the sweep of the demonstration takes */
const SWEEP = 1.9;

interface Demo {
  t: number;
  swept: boolean;
  thrown: boolean;
}

export class Scan extends Figure {
  private readonly view = new RoomView({ capacity: 4200, behind: darkRoom() });
  private readonly grid = roomGrid(CELL);
  private readonly random = seeded(11);
  private readonly say: HTMLElement;
  private readonly finder: HTMLElement;
  private readonly seen: HTMLElement;
  private finderW = 0;
  private finderH = 0;
  /** cubes that are on show but not solid yet */
  private fresh: { i: number; t: number }[] = [];
  private visibleCubes = new Set<number>();
  private complete = false;
  /** where the finder is, as a share of the picture */
  private at: Point = [0.5, 0.6];
  private moves = 0;
  private throws = 0;
  private rest = 0;
  private demo: Demo | null = null;
  /** balls that already have their sentence */
  private readonly told = new WeakSet<ShownBall>();
  private readonly screen = new WeakMap<ShownBall, Point>();

  /** @param onLost called for every ball that nothing caught */
  constructor(
    root: HTMLElement,
    private readonly pageBalls: PageBalls,
    private readonly onLost: () => void,
  ) {
    super(root, part(root, "canvas"));
    this.say = part(root, "#say");
    this.finder = part(root, ".finder");
    this.seen = part(root, "#seen");
    this.listen();
    this.tell("It is dark in here. <b>Sweep to scan the room.</b>");
  }

  protected layout(): void {
    frameScan(this.view, this.w, this.h);
    const { w, h } = finderSize(this.h);
    this.finderW = w;
    this.finderH = h;
    this.finder.style.width = `${w}px`;
    this.finder.style.height = `${h}px`;
    // Another shape of the stage shows other cubes: count again.
    this.visibleCubes = visibleCubes(this.view, this.grid);
    this.complete = this.count() >= COMPLETE;
  }

  private listen(): void {
    const { canvas } = this;
    let down: Point | null = null;
    let moved = false;
    const at = (e: PointerEvent): Point => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button || down) {
        return;
      }
      this.demo = null;
      canvas.setPointerCapture(e.pointerId);
      down = [e.clientX, e.clientY];
      moved = false;
      this.at = at(e);
      this.touch();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!down) {
        if (e.pointerType === "mouse" && !this.demo) {
          this.hold(at(e), false);
        }
        return;
      }
      moved ||= Math.hypot(e.clientX - down[0], e.clientY - down[1]) >= 9;
      if (moved) {
        this.sweep(at(e));
      }
    });
    canvas.addEventListener("pointerup", (e) => {
      if (!down) {
        return;
      }
      down = null;
      this.finder.classList.remove("on");
      if (!moved) {
        this.throwAt(at(e));
      }
    });
    // The browser took the finger over, to scroll the page.
    canvas.addEventListener("pointercancel", () => {
      down = null;
      this.finder.classList.remove("on", "idle");
    });
    canvas.addEventListener("pointerleave", () =>
      this.finder.classList.remove("idle"),
    );
    canvas.addEventListener("blur", () => this.finder.classList.remove("on"));
    canvas.addEventListener("keydown", (e) => this.onKey(e));
    part(this.root, "#lights").addEventListener("click", () => {
      this.demo = null;
      this.dark();
      this.tell("Dark again: nothing is scanned, <b>so nothing holds.</b>");
    });
  }

  private onKey(e: KeyboardEvent): void {
    const move = KEYS[e.key];
    if ((!move && e.key !== "Enter" && e.key !== " ") || !isPlain(e)) {
      return;
    }
    e.preventDefault();
    this.demo = null;
    if (move) {
      const inside = (v: number): number => Math.min(Math.max(v, 0), 1);
      this.sweep([inside(this.at[0] + move[0]), inside(this.at[1] + move[1])]);
    } else {
      this.throwAt(this.at);
    }
  }

  private tell(html: string): void {
    if (this.say.innerHTML !== html) {
      this.say.innerHTML = html;
    }
  }

  private hold([u, v]: Point, on: boolean): void {
    this.finder.classList.toggle("on", on);
    this.finder.classList.toggle("idle", !on);
    const x = u * this.w - this.finderW / 2;
    const y = v * this.h - this.finderH / 2;
    this.finder.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** Moves the finder and reads the depth of everything it passes. */
  private sweep(to: Point): void {
    for (const reading of readingsBetween(this.at, to, this.w, this.h)) {
      this.read(reading);
    }
    this.at = to;
    this.hold(to, true);
    if (!this.demo && ++this.moves === 14 && !this.throws) {
      this.tell("These cubes are solid now. <b>Tap to throw a ball.</b>");
    }
    this.touch();
  }

  private read(reading: Reading): void {
    const area = { w: this.finderW / this.w, h: this.finderH / this.h };
    const { view, grid, random } = this;
    for (const i of readAround(view, grid, random, reading, area)) {
      this.found(i);
    }
    if (this.count() >= COMPLETE && !this.complete) {
      this.complete = true;
      this.tell(
        "Everything you can see from here is scanned. <b>Now try behind the armchair.</b>",
      );
    }
  }

  /** Shows how much of the visible room is scanned and returns it. */
  private count(): number {
    const share = knownShare(this.visibleCubes, this.grid);
    this.seen.textContent = `${share} %`;
    return share;
  }

  private found(i: number): void {
    if (still) {
      this.view.addCube(this.grid, i);
      this.grid.solid[i] = 1;
    } else {
      const wait = this.random() * 0.25;
      this.view.addCube(this.grid, i, wait);
      this.fresh.push({ i, t: SETTLE + wait * 0.3 });
    }
  }

  private dark(): void {
    this.grid.clear();
    this.view.clearCubes();
    this.fresh = [];
    this.complete = false;
    this.count();
    if (still) {
      // Without motion they cannot be seen falling: they are gone at once.
      this.view.balls.forEach(() => this.onLost());
      this.view.clearBalls();
    }
    for (const ball of this.view.balls) {
      ball.asleep = false;
      ball.still = 0;
      this.told.add(ball);
    }
    this.touch();
  }

  private throwAt([u, v]: Point): void {
    const { eye, balls } = this.view;
    const d = this.view.ray(u, v);
    const t = castRay(eye, d)?.t ?? 9;
    const to: Vec3 = [eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t];
    const from: Vec3 = [to[0] * 0.35 + (u < 0.5 ? 0.35 : -0.35), 1.75, 3.1];
    const time = 0.36 + 0.05 * Math.hypot(to[0] - from[0], to[2] - from[2]);
    if (balls.length >= MOST_BALLS) {
      this.view.removeBall(balls.find((o) => o.asleep) ?? balls[0]!);
    }
    const ball = this.view.addBall(newBall(from, aim(from, to, time), 0.62));
    if (!this.demo) {
      this.throws++;
    }
    if (still) {
      this.finish(ball);
    }
    this.touch();
  }

  /** Without motion only the end of the throw is shown. */
  private finish(ball: ShownBall): void {
    while (ball.t < 8 && !ball.asleep && ball.p[1] > -2.5) {
      this.stepOne(ball);
    }
    if (ball.p[1] > -0.2) {
      this.view.placeBall(ball);
    } else {
      this.view.removeBall(ball);
      this.onLost();
    }
  }

  private stepOne(ball: ShownBall): void {
    stepBall(ball, this.grid, () => {
      if (ball.hits > 1 || this.told.has(ball) || this.demo) {
        return;
      }
      const [x, y, z] = ball.p;
      const what = solidAt([x, y - 0.17, z]) ?? solidAt([x, y, z - 0.2]);
      if (what) {
        this.tell(bounceWords(what));
      }
    });
    if (this.told.has(ball)) {
      return;
    }
    // What is really there, although no cube says so?
    const real = solidAt(ball.p);
    if (real) {
      this.told.add(ball);
      this.tell(throughWords(real, this.demo !== null));
    }
  }

  protected onFirstSeen(): void {
    if (!still) {
      // A short demonstration: one sweep, one throw, one loss.
      this.demo = { t: -0.6, swept: false, thrown: false };
      return;
    }
    const looked: Vec3[] = [
      [-0.7, 0.5, 0.2],
      [0, 0.5, -0.9],
      [0.4, 0.2, 0.3],
      [-0.8, 0.7, -1.2],
      [0.2, 0.9, -1.4],
    ];
    for (const p of looked) {
      const [u, v] = this.view.project(p);
      this.read({ u, v, rays: 1400 });
    }
    this.throwAt(this.view.project([-0.1, 0.48, 0.3]));
    this.throws = 0;
    this.tell(
      "Scanned furniture stops a ball. <b>Sweep to scan more, tap to throw.</b>",
    );
  }

  private playDemo(demo: Demo, dt: number): void {
    demo.t += dt;
    if (demo.t > 0 && demo.t < SWEEP) {
      const k = demo.t / SWEEP;
      const s = ease(k);
      const q = this.view.project([
        -1.05 + s * 1.25,
        0.5 + Math.sin(k * 5) * 0.12,
        0.25 - s * 0.05,
      ]);
      if (!demo.swept) {
        demo.swept = true;
        this.at = q;
      }
      this.sweep(q);
    }
    if (demo.t >= SWEEP && !demo.thrown) {
      demo.thrown = true;
      this.finder.classList.remove("on", "idle");
      this.throwAt(this.view.project([-0.02, 0.48, 0.2]));
    }
    if (demo.t > SWEEP + 6) {
      this.demo = null;
    }
  }

  /** Makes cubes solid once they had their time; true while some wait. */
  private harden(dt: number): boolean {
    const waiting = this.fresh.length > 0;
    this.fresh = this.fresh.filter((cube) => {
      cube.t -= dt;
      if (cube.t <= 0) {
        this.grid.solid[cube.i] = 1;
      }
      return cube.t > 0;
    });
    return waiting;
  }

  private step(balls: readonly ShownBall[]): void {
    for (const ball of balls) {
      this.stepOne(ball);
    }
    balls.forEach((ball, i) => {
      for (const other of balls.slice(i + 1)) {
        bump(ball, other);
      }
    });
  }

  protected tick(dt: number): boolean {
    if (still) {
      return false;
    }
    if (this.demo) {
      this.playDemo(this.demo, dt);
    }
    const growing = this.view.animate(dt);
    const hardening = this.harden(dt);
    for (this.rest += dt; this.rest >= STEP; this.rest -= STEP) {
      this.step(this.view.balls);
    }
    const awake = this.view.balls.filter((ball) => !ball.asleep);
    for (const ball of awake) {
      this.view.placeBall(ball);
      this.leave(ball, dt);
    }
    return growing || hardening || awake.length > 0 || this.demo !== null;
  }

  /** Hands a ball over to the page once it has dropped out of the picture. */
  private leave(ball: ShownBall, dt: number): void {
    const [bx, by, bz] = ball.p;
    const [x, y] = this.view.project(ball.p, this.w, this.h);
    const [, edge] = this.view.project([bx, by + 0.115, bz], this.w, this.h);
    const r = Math.max(5, Math.abs(edge - y));
    const from = this.screen.get(ball) ?? [x, y];
    this.screen.set(ball, [x, y]);
    if (y < this.h - r && by > -9) {
      return;
    }
    this.view.removeBall(ball);
    this.onLost();
    if (x < r || x > this.w - r) {
      return;
    }
    const box = this.canvas.getBoundingClientRect();
    const s = Math.max(dt, 0.001);
    this.pageBalls.add({
      x: box.left + x,
      y: box.top + this.h - r,
      vx: (x - from[0]) / s,
      vy: (y - from[1]) / s,
      r,
    });
  }

  protected paint(): void {
    this.view.draw(this.ctx);
  }
}
