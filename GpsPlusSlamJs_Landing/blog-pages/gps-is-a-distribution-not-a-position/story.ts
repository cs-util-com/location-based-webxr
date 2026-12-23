// What happens in the park from one moment to the next: the walk, the readings
// and what follows from them. No drawing in here.

import { fitTrack, middleOf, type Fit, type Pose, type Reading } from "./fit";
import {
  along,
  clamp,
  dist,
  item,
  lengthOf,
  mix,
  mixV,
  randomFrom,
  rotate,
  TAU,
  V,
  wrap,
  type Point,
} from "./geometry";
import { HALL, isBlocked } from "./park";
import {
  FEW,
  FEW_AT,
  LABEL_AT,
  LAYERS,
  RING,
  sceneOf,
  STRAY_AT,
  STRAY_START,
  type Facts,
  type Layer,
  type Scene,
  type SceneName,
} from "./scenes";

/**
 * The phone's own frame lies in the park turned by this. The fit is not told;
 * it has to find it from the readings.
 */
export const TRUE_TURN = 0.95;

/** A glide that is closer to its goal than this has ended; metres or parts. */
const DONE = 0.002;
/** Seconds that every scene stays awake. */
const AWAKE = 12;

/** The part of a glide that is done after `dt` seconds. */
export type Ease = (rate: number) => number;
export const easeOver =
  (dt: number): Ease =>
  (rate) =>
    1 - Math.exp(-dt * rate);

export class Story {
  name: SceneName = "hero";
  scene: Scene = sceneOf("hero");
  /** What the map shows: centre and width. */
  readonly camera = { x: 45, y: 50, w: 40 };
  /** How much of each layer is seen, 0 to 1. */
  readonly layers = Object.fromEntries(
    LAYERS.map((layer) => [layer, 0]),
  ) as Record<Layer, number>;
  /** The person: where, facing which way, metres walked, on the move. */
  readonly me = { x: 47, y: 56, a: 0, step: 0, moving: 0 };
  /** Seconds in the scene. */
  t = 0;
  /** The beat of the ring around the person, in radians. */
  beat = 0;
  /**
   * Nothing moves until the reader does something, so no new picture is
   * needed. The ring ends its beat first.
   */
  isAtRest = false;
  /** The scene plays by itself until the reader takes over. */
  isAlone = true;
  /** The reader's finger holds the person. */
  isHeld = false;
  /** Where the reader wants the person to be. */
  target: Point | null = null;

  /** Where the person has walked in this scene. */
  foot: Point[] = [];
  readings: Reading[] = [];
  /** The reported point, and where it is drawn while it moves. */
  dot = V(46, 54);
  shown = V(46, 54);
  /** Seconds since the last reading. */
  since = 0;
  /** Where the phone's track began. */
  origin = V(0, 0);
  fit: Fit = { turn: 0, shift: V(0, 0), spread: Math.PI };
  /** Where the phone's track is drawn; it glides to the fit. */
  pose: Pose = { turn: 0, shift: V(0, 0) };
  spin = 0;
  stray = V(0, 0);
  label = V(0, 0);
  /** 0 before the code is scanned, 1 when that is done. */
  scanned = 0;
  isSnapping = true;
  /** How far the field of pins has opened, 0 to 1. */
  bloom = 0;

  #arrived = 0;
  #from = V(0, 0);
  /** Metres walked on the scene's route. */
  #onRoute = 0;
  /** How far the readings are off just now, and where the last one was made. */
  #error = V(0, 0);
  #readAt = V(0, 0);
  #chance = randomFrom(1);
  /** The phone's frame lies where it belongs. */
  #isAligned = false;

  enter(name: SceneName): void {
    const scene = sceneOf(name);
    const start = item(scene.walked ?? [scene.start], 0);
    const { odd } = scene;
    const turn = TRUE_TURN + (odd ? odd.turn : -2.2);
    const shift = V(start.x + (odd?.x ?? 0), start.y + (odd?.y ?? 0));
    Object.assign(this, { name, scene, t: 0, isAlone: true, target: null });
    this.isAtRest = false;
    this.beat = 0;
    this.#arrived = 0;
    this.#onRoute = 0;
    this.#from = V(this.me.x, this.me.y);
    this.origin = V(start.x, start.y);
    this.readings = [];
    this.foot = (scene.walked ?? [scene.start]).map((p) => V(p.x, p.y));
    this.#chance = randomFrom(scene.seed ?? 17);
    this.#error = V(4.2, -2.6);
    this.since = 9;
    this.#readAt = V(0, 0);
    this.spin = 0;
    this.scanned = 0;
    this.isSnapping = true;
    this.stray = STRAY_START;
    this.bloom = name === "hero" ? 0 : 1;
    this.label = LABEL_AT;
    this.fit = { turn, shift, spread: Math.PI };
    this.pose = { turn, shift };
  }

  /** The scene starts in place, without a move of the camera or the person. */
  startInPlace(): void {
    const { box, start } = this.scene;
    [this.camera.x, this.camera.y, this.camera.w] = box;
    [this.me.x, this.me.y] = [start.x, start.y];
    this.#from = V(start.x, start.y);
  }

  /** The reader takes over. */
  touch(): void {
    if (this.isAlone) {
      this.isAlone = false;
      this.#arrived = 1;
      this.bloom = 1;
    }
  }

  hold(isHeld: boolean): void {
    this.isHeld = isHeld;
    this.target = isHeld ? V(this.me.x, this.me.y) : null;
  }

  get isNearGlass(): boolean {
    const { x, y } = this.me;
    return (
      x < HALL.x && HALL.x - x < 9 && y > HALL.y - 1 && y < HALL.y + HALL.h + 1
    );
  }

  /** Metres. */
  get walked(): number {
    return lengthOf(this.foot);
  }

  /** The few readings of the scene about mean and median, the stray one last. */
  get few(): Point[] {
    return [...FEW, this.stray];
  }

  /** The scene has played to its end, so it can be shown again. */
  get isOver(): boolean {
    const { route, back, slide, snap, scan, loop = 1 } = this.scene;
    if (this.name === "end") {
      return false;
    }
    return (
      (!this.isAlone && !snap) ||
      (route !== undefined &&
        !back &&
        this.#onRoute >= lengthOf(route) * loop) ||
      (slide === true && this.t > 5) ||
      (scan !== undefined && this.scanned === 1)
    );
  }

  facts(): Facts {
    const { mean, median } = middleOf(this.few);
    return {
      t: this.t,
      bloom: this.bloom,
      error: Math.round(dist(this.me, this.dot)),
      isInRing: dist(this.me, this.shown) < RING,
      readings: this.readings.length,
      walked: this.walked,
      spread: this.fit.spread,
      snap: this.isSnapping,
      isScanned: this.scanned > 0,
      meanError: dist(mean, FEW_AT),
      medianError: dist(median, FEW_AT),
    };
  }

  toLocal(p: Point): Point {
    return rotate(V(p.x - this.origin.x, p.y - this.origin.y), -TRUE_TURN);
  }

  /** @param dt seconds */
  tick(dt: number): void {
    const { scene, camera, layers, me } = this;
    const ease = easeOver(dt);
    this.t += dt;
    me.moving = Math.max(0, me.moving - dt * 5);
    camera.x = mix(camera.x, scene.box[0], ease(3.2));
    camera.y = mix(camera.y, scene.box[1], ease(3.2));
    camera.w = mix(camera.w, scene.box[2], ease(3.2));
    for (const layer of LAYERS) {
      layers[layer] = mix(layers[layer], scene.on[layer] ?? 0, ease(5));
    }
    if (this.#arrived < 1 && this.isAlone) {
      this.#arrive(dt);
    } else {
      this.#move(dt, ease);
      this.#listen(dt);
    }
    for (const reading of this.readings) {
      reading.age += dt;
    }
    this.shown = mixV(this.shown, this.dot, ease(9));
    if (this.t > 1.5) {
      this.bloom = mix(this.bloom, 1, ease(1.8));
    }
    this.#align(dt, ease);
    this.#play(dt, ease);
    this.#rest(dt);
  }

  #rest(dt: number): void {
    const canRest =
      this.t > AWAKE &&
      !this.isHeld &&
      this.target === null &&
      !this.#goesOn() &&
      this.#hasSettled();
    if (canRest && this.isAtRest) {
      return;
    }
    const next = this.beat + dt * 2.6;
    const whole = Math.floor(next / TAU) * TAU;
    this.isAtRest = canRest && whole > this.beat;
    this.beat = this.isAtRest ? whole : next;
  }

  /** Something is still to come without the reader. */
  #goesOn(): boolean {
    const { scene, scanned, isAlone } = this;
    const isScanning = scanned > 0 ? scanned < 1 : isAlone && !!scene.scan;
    return isScanning || this.#isWalking() || this.#isReading();
  }

  /** The person walks the scene's route. */
  #isWalking(): boolean {
    const { route, back, loop = 1 } = this.scene;
    if (!this.isAlone || !route) {
      return false;
    }
    return back === true || this.#onRoute < lengthOf(route) * loop;
  }

  /** Readings come with the clock, or the phone's frame turns on one spot. */
  #isReading(): boolean {
    const { sigma, every, limit = Infinity } = this.scene;
    // After the code is scanned the readings change nothing on the map.
    if (sigma === undefined || this.scanned === 1) {
      return false;
    }
    const isDue = every !== undefined && this.readings.length < limit;
    return isDue || this.since < 0.7 || this.#isOpen();
  }

  /** Enough readings, but from one spot: they leave every direction open. */
  #isOpen(): boolean {
    const { fit, limit } = this.scene;
    return (
      fit === true &&
      limit !== undefined &&
      this.readings.length >= 20 &&
      this.walked < 1.5
    );
  }

  /** Every glide has come to its end. */
  #hasSettled(): boolean {
    const { camera, scene, layers, me } = this;
    const [x, y, w] = scene.box;
    return (
      (this.scanned === 1 || this.#isAligned) &&
      me.moving === 0 &&
      Math.abs(camera.x - x) + Math.abs(camera.y - y) < DONE &&
      Math.abs(camera.w - w) < DONE &&
      (this.scanned === 1 || dist(this.shown, this.dot) < DONE) &&
      LAYERS.every(
        (layer) => Math.abs(layers[layer] - (scene.on[layer] ?? 0)) < DONE,
      )
    );
  }

  /** The person walks over to where the new scene begins. */
  #arrive(dt: number): void {
    const { me } = this;
    this.#arrived = Math.min(1, this.#arrived + dt / 0.9);
    const k = this.#arrived;
    const p = mixV(this.#from, this.scene.start, k * k * (3 - 2 * k));
    const d = dist(p, me);
    if (d > 0.01) {
      me.a += wrap(Math.atan2(p.y - me.y, p.x - me.x) - me.a) * 0.2;
      me.moving = 1;
    }
    me.step += d;
    [me.x, me.y] = [p.x, p.y];
    if (k === 1) {
      this.t = 0;
      this.beat = 0;
    }
  }

  #move(dt: number, ease: Ease): void {
    const { me, target, scene } = this;
    if (target) {
      const d = dist(target, me);
      const step = this.isHeld ? d * ease(22) : Math.min(d, dt * 7);
      const goesOn = d > 0.02 && this.#walkTo(mixV(me, target, step / d));
      if (!goesOn && !this.isHeld) {
        this.target = null;
      }
      return;
    }
    const { route, speed = 0, back, loop = 1, wait = 0.3 } = scene;
    if (!this.isAlone || !route || this.t <= wait) {
      return;
    }
    const all = lengthOf(route);
    const before = this.#onRoute;
    this.#onRoute += dt * speed;
    if (back) {
      const k = (this.#onRoute / all) % 2;
      this.#walkTo(along(route, all * (k > 1 ? 2 - k : k)));
    } else if (this.#onRoute < all * loop) {
      this.#walkTo(along(route, this.#onRoute % all));
    } else if (before < all * loop) {
      this.#walkTo(along(route, all));
    }
  }

  /**
   * One step, along a wall or a shore where the straight way is blocked.
   *
   * @returns false where that leads nowhere either; then no step is made,
   *   unless the reader's hand is what pushes.
   */
  #walkTo(p: Point): boolean {
    const { me, foot } = this;
    const d = dist(p, me);
    if (d < 0.004) {
      return true;
    }
    const free = [p, V(p.x, me.y), V(me.x, p.y)].find((q) => !isBlocked(q));
    if (!this.isHeld && (!free || dist(free, me) < d * 0.05)) {
      return false;
    }
    if (d > 0.012) {
      me.a += wrap(Math.atan2(p.y - me.y, p.x - me.x) - me.a) * 0.22;
    }
    if (free) {
      [me.x, me.y] = [free.x, free.y];
    }
    me.step += d;
    me.moving = 1;
    const last = foot.at(-1);
    if (last && dist(last, me) > 0.3) {
      foot.push(V(me.x, me.y));
    }
    if (foot.length > 400) {
      foot.shift();
    }
    return true;
  }

  /** Readings come with the clock, or with every few steps. */
  #listen(dt: number): void {
    const { scene, readings } = this;
    const { sigma, limit, every, metre = 0.9 } = scene;
    if (sigma === undefined) {
      return;
    }
    this.since += dt;
    const isFull = limit !== undefined && readings.length >= limit;
    const byTime = every !== undefined && this.since > every && !isFull;
    const byStep =
      dist(this.me, this.#readAt) > metre && (scene.fit || this.since > 0.35);
    if (
      readings.length === 0 ||
      byTime ||
      (byStep && !(isFull && this.isAlone))
    ) {
      this.#read(sigma);
    }
  }

  #read(sigma: number): void {
    const { scene, me, readings } = this;
    const e = this.#error;
    // A receiver's error wanders; for the counted readings it is fresh noise.
    const kept = scene.fit || scene.keep ? 0 : 0.55;
    const fresh = sigma * Math.sqrt(1 - kept * kept);
    e.x = e.x * kept + this.#chance.gauss() * fresh;
    e.y = e.y * kept + this.#chance.gauss() * fresh;
    const { x, y } = scene.lean ?? V(0, 0);
    this.dot =
      scene.glass && this.isNearGlass
        ? V(29 + e.x * 0.8, me.y + 8 + e.y * 0.8)
        : V(me.x + e.x + x, me.y + e.y + y);
    readings.push({ ...this.dot, local: this.toLocal(me), age: 0 });
    if (readings.length > (scene.fit ? 60 : (scene.keep ?? 8))) {
      readings.shift();
    }
    if (scene.fit) {
      this.fit = fitTrack(readings, sigma);
    }
    this.since = 0;
    this.#readAt = V(me.x, me.y);
  }

  /** Where the phone's frame lies in the park just now. */
  #align(dt: number, ease: Ease): void {
    const { scene, pose, fit } = this;
    let goal: Pose = fit;
    if (scene.slide && this.t > 1.6) {
      goal = { turn: TRUE_TURN, shift: this.origin };
    }
    if (this.#isOpen()) {
      this.spin += dt * 0.55;
      goal = { turn: fit.turn + this.spin, shift: fit.shift };
    }
    const gap = Math.abs(wrap(goal.turn - pose.turn));
    this.#isAligned = gap + dist(goal.shift, pose.shift) < DONE;
    const rate = ease(scene.slide ? 1.5 : this.spin ? 9 : 4.5);
    this.pose = {
      turn: pose.turn + wrap(goal.turn - pose.turn) * rate,
      shift: mixV(pose.shift, goal.shift, rate),
    };
  }

  /** What only one scene has: the code, the stray reading, the snapping. */
  #play(dt: number, ease: Ease): void {
    const { scene, me, dot } = this;
    const isDue = scene.scan !== undefined && this.t > scene.scan;
    if (isDue && !this.scanned && this.isAlone) {
      this.scanned = 0.001;
    }
    if (this.scanned) {
      this.scanned = clamp(this.scanned + dt / 0.9, 0, 1);
    }
    if (scene.few && this.isAlone && this.t > 0.9) {
      this.stray = mixV(this.stray, STRAY_AT, ease(1.8));
    }
    if (scene.snap) {
      const jump = V(LABEL_AT.x + dot.x - me.x, LABEL_AT.y + dot.y - me.y);
      this.label = mixV(
        this.label,
        this.isSnapping ? jump : LABEL_AT,
        ease(14),
      );
    }
  }
}
