// Balls that fell out of the room. They drop down the page itself and bounce on
// the words of the headline.

import { context2d } from "./dom";
import { Rest } from "./rest";

export function drawBall(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  turn: number,
): void {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.beginPath();
  g.arc(0, 0, r, 0, 7);
  g.fillStyle = "#f04a26";
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = "#fff1d6";
  g.fillRect(-r, -r * 0.3, r * 2, r * 0.6);
  g.fillStyle = "#24151b";
  g.fillRect(-r, -r * 0.09, r * 2, r * 0.18);
  g.restore();
  g.rotate(-turn);
  g.beginPath();
  g.arc(-r * 0.32, -r * 0.4, r * 0.2, 0, 7);
  g.fillStyle = "rgb(255 255 255 / 55%)";
  g.fill();
  g.restore();
}

/** A ball that leaves the picture: window pixels and pixels per second. */
export interface FallingBall {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly r: number;
}

/** The same ball in page pixels. */
export type PageBall = { -readonly [K in keyof FallingBall]: number } & {
  turn: number;
  spin: number;
  /** seconds since it left the picture */
  age: number;
  readonly rest: Rest;
  /** the words hold it no longer */
  loose: boolean;
};

/** After this many seconds no word holds a ball any more. */
const LONG_ENOUGH = 8;

export const pageBall = ({ x, y, vx, vy, r }: FallingBall): PageBall => ({
  x,
  y,
  vx,
  vy,
  r,
  turn: 0.5,
  spin: vx / r,
  age: 0,
  rest: new Rest(3, 1),
  loose: false,
});

export interface Box {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** One moment of a ball that falls down the page and hits words. */
export function fall(b: PageBall, dt: number, words: readonly Box[]): void {
  b.vy += 2300 * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.turn += b.spin * dt;
  for (const w of words) {
    const dx = b.x - Math.min(Math.max(b.x, w.x0), w.x1);
    const dy = b.y - Math.min(Math.max(b.y, w.y0), w.y1);
    const d = Math.hypot(dx, dy);
    if (d >= b.r || d === 0) {
      continue;
    }
    const nx = dx / d;
    const ny = dy / d;
    b.x += nx * (b.r - d);
    b.y += ny * (b.r - d);
    const into = b.vx * nx + b.vy * ny;
    if (into > 0) {
      continue;
    }
    const bounce = into < -80 ? 0.55 : 0;
    b.vx -= (1 + bounce) * into * nx;
    b.vy -= (1 + bounce) * into * ny;
    // A headline is no place to rest: every landing nudges the ball on.
    if (ny < -0.7) {
      b.vx += (b.vx >= 0 ? 1 : -1) * 26;
    }
    b.spin = b.vx / b.r;
  }
}

/** Like `fall`, but a ball that the words caught falls through them. */
export function drop(b: PageBall, dt: number, words: readonly Box[]): void {
  fall(b, dt, b.loose ? [] : words);
  b.age += dt;
  b.loose ||= b.rest.after(dt, [b]) || b.age > LONG_ENOUGH;
}

export class PageBalls {
  private balls: PageBall[] = [];
  private canvas: HTMLCanvasElement | null = null;
  private words: Box[] = [];
  private density = 1;
  private last = 0;

  /** @param headline one element per word */
  constructor(private readonly headline: readonly HTMLElement[]) {}

  private measure(): void {
    this.words = this.headline.map((word) => {
      const r = word.getBoundingClientRect();
      const size = Number.parseFloat(getComputedStyle(word).fontSize);
      const air = (r.height - size) / 2;
      return {
        x0: r.left,
        x1: r.right,
        y0: r.top + scrollY + air + size * 0.14,
        y1: r.bottom + scrollY - air - size * 0.16,
      };
    });
  }

  private makeCanvas(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.className = "page-balls";
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);
    return canvas;
  }

  add({ x, y, vx, vy, r }: FallingBall): void {
    this.canvas ??= this.makeCanvas();
    const { canvas } = this;
    if (this.balls.length === 0) {
      this.measure();
      canvas.hidden = false;
      this.density = Math.min(devicePixelRatio || 1, 2);
      canvas.width = document.documentElement.clientWidth * this.density;
      canvas.height = innerHeight * this.density;
      this.last = performance.now();
      const g = context2d(canvas);
      requestAnimationFrame((now) => this.tick(g, now));
    }
    this.balls.push(
      pageBall({ x, y: y + scrollY, vx, vy: Math.min(vy, 900), r }),
    );
  }

  private tick(g: CanvasRenderingContext2D, now: number): void {
    let left = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    for (; left > 0; left -= 1 / 120) {
      for (const ball of this.balls) {
        drop(ball, Math.min(left, 1 / 120), this.words);
      }
    }
    g.setTransform(this.density, 0, 0, this.density, 0, 0);
    g.clearRect(0, 0, g.canvas.width, g.canvas.height);
    const end = scrollY + innerHeight;
    this.balls = this.balls.filter(
      (b) => b.y - b.r < end && b.y > scrollY - 900,
    );
    for (const b of this.balls) {
      drawBall(g, b.x, b.y - scrollY, b.r, b.turn);
    }
    if (this.balls.length > 0) {
      requestAnimationFrame((next) => this.tick(g, next));
    } else {
      g.canvas.hidden = true;
    }
  }
}
