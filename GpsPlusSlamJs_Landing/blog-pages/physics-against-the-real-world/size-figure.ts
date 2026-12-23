// How large may a cube be? The same ball is thrown at the pole of the lamp,
// which exists only when the cubes are small enough.

import {
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
} from "three";

import { darkRoom } from "./dark-room";
import { onTap, part } from "./dom";
import { Figure, still } from "./figure";
import { aim, newBall, STEP, stepBall } from "./physics";
import { LAMP, type Vec3 } from "./room";
import { type LampRoom, lampRoom, SIZES } from "./sizes";
import { RoomView, type ShownBall } from "./stage";

const VERDICT = [
  "Is this still a living room? <b>The lamp has no pole at all.</b>",
  "The pole has vanished. <b>The ball flies through, the shade just hangs there.</b>",
  "The pole is one chunky column. <b>It stops the ball.</b>",
  "A slimmer lamp, a neater shelf. <b>It stops the ball.</b>",
  "Fine enough for every book. <b>Now look at the bar below.</b>",
];
/** The number of the finest cubes fills the bar. */
const FULL_BAR = 14200;
const FROM: Vec3 = [0.35, 1.35, 1.9];
const THROW = aim(FROM, [LAMP.x - 0.012, 0.82, LAMP.z], 0.55);

/** The lamp as it really is, drawn in thin lines over the cubes. */
function lampOutline(): Group {
  const look = { color: 0xfff1d6, transparent: true, depthTest: false };
  const pole = new Mesh(
    new CylinderGeometry(0.014, 0.014, 1.28, 8),
    new MeshBasicMaterial({ ...look, opacity: 0.9 }),
  );
  pole.position.set(LAMP.x, 0.64, LAMP.z);
  const shade = new LineSegments(
    new EdgesGeometry(new SphereGeometry(1, 10, 6), 1),
    new LineBasicMaterial({ ...look, opacity: 0.6 }),
  );
  shade.scale.set(0.23, 0.2, 0.23);
  shade.position.set(LAMP.x, 1.45, LAMP.z);
  pole.renderOrder = shade.renderOrder = 5;
  return new Group().add(pole, shade);
}

export class Size extends Figure {
  private readonly view = new RoomView({ capacity: 15000, behind: darkRoom() });
  private readonly outline = lampOutline();
  private readonly slider: HTMLInputElement;
  private readonly say: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly rooms = new Map<number, LampRoom>();
  private level = 0;
  private ball: ShownBall | null = null;
  private told = false;
  private carry = 0;
  /** seconds until the cubes get smaller by themselves; 0 when they will not */
  private demo = 2.6;

  constructor(root: HTMLElement) {
    super(root, part(root, "canvas"));
    this.slider = part(root, "input");
    this.say = part(root, ".say");
    this.bar = part(root, ".bar i");
    this.view.scene.add(this.outline);
    this.slider.addEventListener("input", () => {
      this.demo = 0;
      this.show(this.slider.valueAsNumber);
      this.launch();
    });
    onTap(this.canvas, () => {
      this.demo = 0;
      this.launch();
    });
  }

  private get room(): LampRoom {
    const made = this.rooms.get(this.level) ?? lampRoom(this.level);
    this.rooms.set(this.level, made);
    return made;
  }

  protected layout(): void {
    const aspect = this.w / this.h;
    this.view.frame(
      aspect > 1.1
        ? { at: [0.62, 0.95, -1], w: 3, h: 2.55, pitch: 0.24, yaw: -0.16 }
        : { at: [0.72, 1.02, -1], w: 2.35, h: 2.75, pitch: 0.24, yaw: -0.16 },
      aspect,
    );
    if (this.rooms.size === 0) {
      this.show(this.slider.valueAsNumber);
    }
    if (still && !this.ball) {
      this.launch();
    }
  }

  protected onFirstSeen(): void {
    if (!still) {
      setTimeout(() => this.launch(), 400);
    }
  }

  private show(level: number): void {
    this.level = level;
    const { grid, total, hasPole } = this.room;
    this.view.setGrid(grid);
    this.outline.visible = !hasPole;
    this.bar.style.transform = `scaleX(${Math.max(total / FULL_BAR, 0.012)})`;
    this.slider.setAttribute(
      "aria-valuetext",
      `cubes of ${Math.round(SIZES[level]! * 100)} centimetres, ${total} of them, lamp pole ${hasPole ? "present" : "missing"}`,
    );
    this.touch();
  }

  private launch(): void {
    this.view.clearBalls();
    this.ball = this.view.addBall(newBall(FROM, THROW, 0.66));
    this.told = false;
    this.carry = 0;
    if (still) {
      while (this.ball.t < 0.62) {
        this.step(this.ball);
      }
      this.view.placeBall(this.ball);
    }
    this.touch();
  }

  private step(ball: ShownBall): void {
    stepBall(ball, this.room.grid);
    if (!this.told && (ball.hits || ball.p[2] < LAMP.z)) {
      this.told = true;
      this.say.innerHTML = VERDICT[this.level] ?? "";
    }
  }

  /** Large cubes: straight through. One size smaller: it holds. */
  private playDemo(dt: number): void {
    this.demo -= dt;
    if (this.demo <= 0) {
      this.demo = 0;
      this.slider.value = "2";
      this.show(2);
      this.launch();
    }
  }

  protected tick(dt: number): boolean {
    if (!this.ball || still) {
      return false;
    }
    if (this.demo > 0) {
      this.playDemo(dt);
    }
    const { ball } = this;
    for (this.carry += dt; this.carry >= STEP; this.carry -= STEP) {
      this.step(ball);
    }
    this.view.placeBall(ball);
    return this.demo > 0 || (!ball.asleep && ball.p[1] > -5);
  }

  protected paint(): void {
    this.view.draw(this.ctx);
  }
}
