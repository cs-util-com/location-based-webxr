// The same throw at the desk: the recorded walk is replayed, then the ball is
// launched. The first run leaves beads; the next one hits every bead again.

import { Beads } from "./beads";
import { darkRoom } from "./dark-room";
import { onTap, part } from "./dom";
import { Figure, still } from "./figure";
import { aim, type Ball, newBall, STEP, stepBall } from "./physics";
import type { Vec3 } from "./room";
import { RoomView, type ShownBall } from "./stage";
import { knownAt, type Recording } from "./walk";

/** one colour per bounciness */
const TRAIL = [
  0x7fd0c4, 0xb9d08f, 0xf8cd62, 0xff9f6b, 0xff7a9a, 0xd9a4ff, 0xffffff,
];
const FROM: Vec3 = [1.8, 1.8, 1.4];
const THROW = aim(FROM, [-0.6, 0.6, 0.18], 0.6);
/** seconds for the whole walk */
const REPLAY = 1.5;
/** seconds before the first run is repeated by itself */
const BREAK = 0.9;
/** steps between two beads */
const BEAD = 7;
/** paths that stay on show */
const MOST_PATHS = 3;

/** One bounciness: the path its first run took. */
interface Path {
  readonly beads: Beads;
  points: Vec3[];
  full: boolean;
}

/** One throw. */
interface Run {
  readonly path: Path;
  readonly ball: Ball;
  shown: ShownBall | null;
  t: number;
  carry: number;
  steps: number;
  /** beads this run has passed, and whether it hit them all */
  met: number;
  missed: boolean;
}

export class Desk extends Figure {
  private readonly view = new RoomView({ capacity: 3200, behind: darkRoom() });
  private readonly slider: HTMLInputElement;
  private readonly caption: HTMLElement;
  private readonly reel: HTMLElement;
  /** by bounciness, newest last */
  private readonly paths = new Map<number, Path>();
  private recording: Recording | null = null;
  private current: Run | null = null;
  private playing = false;
  /** seconds until the run is repeated; null when it is not */
  private again: number | null = null;

  constructor(root: HTMLElement) {
    super(root, part(root, "canvas"));
    this.slider = part(root, "input");
    this.caption = part(root, "figcaption");
    this.reel = part(root, ".reel i");
    const press = (): void => {
      this.again = null;
      this.run();
    };
    part(root, "button").addEventListener("click", press);
    this.slider.addEventListener("change", press);
    this.slider.addEventListener("input", () => this.name());
    this.name();
    onTap(this.canvas, press);
  }

  private name(): void {
    this.slider.setAttribute(
      "aria-valuetext",
      `${this.slider.valueAsNumber + 1} of ${TRAIL.length}`,
    );
  }

  /** The recording is ready: from now on it can be replayed. */
  use(recording: Recording): void {
    this.recording = recording;
    for (const i of recording.order) {
      this.view.addCube(recording.grid, i);
    }
    if (still) {
      this.run();
      this.run();
    } else if (this.seenOnce) {
      this.show();
    }
    this.touch();
  }

  protected layout(): void {
    this.view.frame(
      { at: [-0.1, 0.72, -0.05], w: 4.6, h: 3.05, pitch: 0.62, yaw: -0.1 },
      this.w / this.h,
    );
  }

  protected onFirstSeen(): void {
    if (!still) {
      this.show();
    }
  }

  /** Two runs in a row, so that the second can be seen to follow the first. */
  private show(): void {
    this.again = BREAK;
    this.run();
  }

  private pathFor(bounciness: number): Path {
    const path = this.paths.get(bounciness) ?? {
      beads: new Beads(this.view.scene, TRAIL[bounciness] ?? 0xffffff, 0.034),
      points: [],
      full: false,
    };
    this.paths.delete(bounciness);
    this.paths.set(bounciness, path);
    const [oldest] = this.paths.entries();
    if (this.paths.size > MOST_PATHS && oldest) {
      oldest[1].beads.remove();
      this.paths.delete(oldest[0]);
    }
    if (!path.full) {
      path.beads.clear();
      path.points = [];
    }
    return path;
  }

  private run(): void {
    if (!this.recording) {
      return;
    }
    if (this.current) {
      const { beads, points } = this.current.path;
      points.forEach((p, i) => beads.swell(i, p, 1));
    }
    this.view.clearBalls();
    const bounciness = this.slider.valueAsNumber;
    const run: Run = {
      path: this.pathFor(bounciness),
      ball: newBall(FROM, THROW, 0.3 + 0.08 * bounciness),
      shown: null,
      t: 0,
      carry: 0,
      steps: 0,
      met: 0,
      missed: false,
    };
    this.current = run;
    this.playing = true;
    if (still) {
      const ball = this.view.addBall(run.ball);
      while (!ball.asleep && ball.t < 12) {
        this.step(run, this.recording);
      }
      this.view.placeBall(ball);
      this.end(run);
    }
    this.touch();
  }

  private step(run: Run, { grid }: Recording): void {
    stepBall(run.ball, grid);
    if (run.steps++ % BEAD) {
      return;
    }
    const { full, beads, points } = run.path;
    const { p } = run.ball;
    if (!full) {
      points.push([...p]);
      beads.add(p);
      return;
    }
    // Is the ball exactly where it was in the first run?
    const q = points[run.met];
    if (q && p.every((v, k) => v === q[k])) {
      beads.swell(run.met, q, 1.7);
    } else {
      run.missed = true;
    }
    run.met++;
  }

  private end(run: Run): void {
    this.playing = false;
    this.reel.style.transform = "none";
    if (!run.path.full) {
      run.path.full = true;
      this.caption.innerHTML =
        "The beads mark its path. <b>Replay it: does it take the same one?</b>";
    } else {
      this.caption.innerHTML = run.missed
        ? "This run took another path."
        : "Every bead hit again. <b>Same recording, same launch, same path.</b>";
    }
  }

  protected tick(dt: number): boolean {
    const { current: run, recording } = this;
    if (still || !run || !recording) {
      return false;
    }
    if (!this.playing) {
      if (this.again === null) {
        return false;
      }
      this.again -= dt;
      if (this.again <= 0) {
        this.again = null;
        this.run();
      }
      return true;
    }
    run.t += dt;
    const k = Math.min(run.t / REPLAY, 1);
    this.view.showFirst(knownAt(recording, k));
    this.reel.style.transform = `scaleX(${k})`;
    if (k === 1) {
      this.fly(run, recording, dt);
    }
    return true;
  }

  private fly(run: Run, recording: Recording, dt: number): void {
    run.shown ??= this.view.addBall(run.ball);
    run.carry += dt;
    while (run.carry >= STEP && !run.ball.asleep) {
      run.carry -= STEP;
      this.step(run, recording);
    }
    this.view.placeBall(run.shown);
    if (run.ball.asleep || run.ball.t > 14) {
      this.end(run);
    }
  }

  protected paint(): void {
    this.view.draw(this.ctx);
  }
}
