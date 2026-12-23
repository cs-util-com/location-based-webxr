// What stands in the park for a scene, collected so that it can be painted
// from the back to the front.

import type { Brush } from "./brush";
import { roomFor, type Field } from "./field";
import { middleOf } from "./fit";
import {
  clamp,
  item,
  KX,
  mix,
  mixV,
  randomFrom,
  rotate,
  toGround,
  V,
  type Point,
} from "./geometry";
import { CODE } from "./park";
import { paintPerson } from "./person";
import { toneOf, type PlacePin } from "./pins";
import { CODE_LABEL_AT, LABEL_AT } from "./scenes";
import { INK, WHITE, type Rect } from "./shapes";
import { paintCode, paintGhost, paintPeg, paintSign } from "./signs";
import type { Story } from "./story";

/** The pin of the reported point is the tallest; metres. */
export const TALL = 5.3;

/** Where the label could be instead, as a turn and an offset. */
const GHOSTS = (() => {
  const { gauss } = randomFrom(21);
  return Array.from({ length: 22 }, () => ({
    turn: gauss(),
    x: gauss(),
    y: gauss(),
  }));
})();

const depthOf = (p: Point) => {
  const g = toGround(p);
  return g.x + g.y;
};

export class Standing {
  /** What to paint; the lowest depth lies furthest back. */
  readonly items: { depth: number; paint: () => void }[] = [];
  /** The parts of the stage these things may cover. */
  readonly spots: Rect[] = [];

  constructor(
    readonly brush: Brush,
    readonly pin: PlacePin,
    readonly isStill: () => boolean,
  ) {}

  collect(story: Story, field: Field): void {
    const { brush } = this;
    const { layers, me, shown, label } = story;
    this.items.length = this.spots.length = 0;
    this.#put(me, 1.6, 3.4, () => paintPerson(brush, me));
    if (layers.cloud > 0.02) {
      this.#addField(story, field);
    }
    if (Math.max(layers.gps, layers.past) > 0.02) {
      this.#addReadings(story);
    }
    if (layers.dot > 0.02) {
      this.#put(shown, 1.8, 7, () =>
        brush.faded(layers.dot * 1.5, () => this.#report(story)),
      );
    }
    if (layers.label > 0.02) {
      this.#put(label, 2.6, 5, () =>
        paintSign(brush, label, "Bench", layers.label),
      );
    }
    if (layers.code > 0.02) {
      this.#put(CODE, 3, 5, () =>
        paintCode(brush, me, story.scanned, layers.code),
      );
    }
    if (layers.ghosts > 0.02) {
      this.#addGhosts(story);
    }
    if (layers.mean > 0.02) {
      this.#addMiddle(story);
    }
  }

  /** @param reach how far it goes to the sides, and `height` up, in metres */
  #put(p: Point, reach: number, height: number, paint: () => void): void {
    const { view } = this.brush;
    const [x, y] = view.at(p);
    const [a, b] = [reach * view.big, height * view.big];
    this.spots.push([x - a, y - b, x + a, y + a * 0.6]);
    this.items.push({ depth: depthOf(p), paint });
  }

  #addField({ scene, shown, dot }: Story, field: Field): void {
    const { view } = this.brush;
    const { s } = view.lens;
    const head = clamp(s * 0.27, 2.5, 5.6);
    const stem = clamp(s * 0.085, 1, 2.2);
    for (const q of field.up) {
      if (q.dot < 0.35) {
        continue;
      }
      const r = head * q.dot * mix(0.5, 1, clamp(q.h * 1.5, 0, 1));
      const tone = toneOf(clamp(q.h / 2.6, 0, 1));
      this.items.push({
        depth: depthOf(q),
        paint: () => this.pin(q, { h: q.h, head: r, stem }, { tone }),
      });
    }
    const w = (scene.sigma ?? 3) * 3.6 * s + 30;
    for (const [x, y] of [view.at(shown), view.at(dot)]) {
      this.spots.push([x - w, y - w * 0.6 - 5 * s, x + w, y + w * 0.6]);
    }
  }

  /** Every reading is one pin that drops from above; old ones grow faint. */
  #addReadings({ scene, readings, layers, me }: Story): void {
    const { brush } = this;
    const { view } = brush;
    const { big: m, enlarged: u } = view;
    const last = readings.length - 1;
    const seen = Math.max(layers.gps, layers.past);
    const doesFade = scene.keep !== undefined && scene.keep < 20 && last > 0;
    readings.forEach((q, i) => {
      // The newest one is the tall pin of the reported point.
      if (layers.dot > 0.5 && i === last) {
        return;
      }
      const drop = this.isStill() ? 0 : Math.max(0, 1 - (q.age / 0.34) ** 2);
      const alpha = seen * (doesFade ? mix(0.35, 1, i / last) : 1);
      const h = Math.min(1.9 * u, roomFor(q, 1.9 * u, me, u) + 0.25 * u);
      const [x, y] = view.at(q);
      this.spots.push([x - m, y - (3 * m + 7 * view.lens.s), x + m, y + m]);
      const size = { h, head: m * 0.27, stem: m * 0.1 };
      const look = { tone: 2, z: drop * 7, rim: 1 } as const;
      this.items.push({
        depth: depthOf(q),
        paint: () => brush.faded(alpha, () => this.pin(q, size, look)),
      });
    });
  }

  /** The reported point hops from reading to reading. */
  #report({ shown, me, since }: Story): void {
    const { big: m, enlarged: u } = this.brush.view;
    const hop = clamp(since / 0.34, 0, 1);
    const z = this.isStill() ? 0 : Math.sin(hop * Math.PI) * 1.6;
    // Where it stands before the person, the stem lets them show through.
    const [a, b] = [toGround(shown), toGround(me)];
    const [dx, dy] = [(a.x - b.x) / u, (a.y - b.y) / u];
    const isBefore = dx + dy > 0 && dx + dy < 7;
    const beside = clamp(Math.abs(dx - dy) * KX * 2 - 0.8, 0, 1);
    const thin = isBefore ? mix(0.4, 1, beside) : 1;
    this.pin(
      shown,
      { h: TALL * u, head: m * 0.46, stem: m * 0.15 },
      { tone: 2, z: z * u, rim: 1.5, thin },
    );
  }

  /** Every faint sign is one place where the label could still be. */
  #addGhosts({ scanned, fit, walked, me, layers }: Story): void {
    const { brush } = this;
    const rest = 1 - scanned;
    const open = Math.min(1.25, fit.spread * 0.42) * rest;
    const slack = mix(0.5, 3.4, Math.exp(-walked / 5)) * rest;
    const goal = mixV(LABEL_AT, CODE_LABEL_AT, scanned);
    const way = V(goal.x - me.x, goal.y - me.y);
    const close = clamp(1.25 - open * 2 - slack * 0.3, 0, 1);
    const alpha = layers.ghosts * (scanned >= 1 ? 0 : 0.8 - close * 0.45);
    for (const { turn, x, y } of GHOSTS) {
      const q = rotate(way, turn * open);
      const spot = V(me.x + q.x + x * slack, me.y + q.y + y * slack);
      this.#put(spot, 1.2, 3, () => paintGhost(brush, spot, alpha));
    }
    this.#put(goal, 2.6, 5, () =>
      paintSign(brush, goal, "Bench", close * layers.ghosts),
    );
  }

  /** A few readings, and the two pegs for their mean and median. */
  #addMiddle({ few, stray, layers }: Story): void {
    const { brush } = this;
    const { mean, median } = middleOf(few);
    const { big: m, enlarged: u } = brush.view;
    const seen = (paint: () => void) => () => brush.faded(layers.mean, paint);
    const one = (q: Point, h: number, r: number) => {
      const size = { h: h * u, head: r * m, stem: m * 0.11 };
      return seen(() => this.pin(q, size, { tone: 2, rim: 1 }));
    };
    for (let i = 0; i < few.length - 1; i++) {
      const q = item(few, i);
      this.#put(q, 1, 3, one(q, 1.5, 0.27));
    }
    this.#put(stray, 1.6, 4, one(stray, 2.3, 0.42));
    const peg = (p: Point, colors: readonly [string, string]) =>
      this.#put(
        p,
        1.2,
        3,
        seen(() => paintPeg(brush, p, colors)),
      );
    peg(mean, [INK, WHITE]);
    peg(median, [WHITE, INK]);
  }
}
