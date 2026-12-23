// A heap of balls in a box, seen from the side. Pixels, without a browser.

import { Rest } from "./rest";

export interface HeapBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
}

/** Most balls that fit nicely. */
const MOST = 60;

export class Heap {
  readonly balls: HeapBall[] = [];
  readonly r: number;
  private readonly rest = new Rest(1, 0.5);

  /** An empty box, open at the top. */
  constructor(
    private readonly w: number,
    private readonly h: number,
  ) {
    this.r = Math.min(24, Math.max(15, w / 24));
  }

  /** Drops balls until `n` lie here; `atOnce` skips the fall. */
  fill(n: number, atOnce: boolean): void {
    while (this.balls.length < Math.min(n, MOST)) {
      const i = this.balls.length;
      this.balls.push({
        x: (((i * 0.618) % 1) * 0.56 + 0.22) * this.w,
        y: -this.r * (1.5 + i * (atOnce ? 1.6 : 2.4)),
        vx: (((i * 7) % 5) - 2) * 14,
        vy: 0,
        turn: i,
      });
    }
    if (atOnce) {
      for (let k = 0; k < 900; k++) {
        this.step(1 / 120);
      }
    }
  }

  /** Kicks the heap from a point. */
  kick(x: number, y: number): void {
    for (const b of this.balls) {
      const dx = b.x - x;
      const d = Math.hypot(dx, b.y - y);
      const s = Math.max(0, 1 - d / 190);
      b.vx += (dx / (d + 8)) * 420 * s;
      b.vy -= 820 * s;
    }
    this.rest.wake();
  }

  /** Moves on by `dt` seconds; true while something still moves. */
  advance(dt: number): boolean {
    const time = Math.min(dt, 0.05);
    for (let left = time; left > 0; left -= 1 / 120) {
      this.step(Math.min(left, 1 / 120));
    }
    return !this.rest.after(time, this.balls);
  }

  private step(dt: number): void {
    for (const b of this.balls) {
      b.vy += 1700 * dt;
      b.vx *= 1 - 0.6 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.turn += (b.vx / this.r) * dt;
    }
    for (let k = 0; k < 3; k++) {
      this.balls.forEach((a, i) => {
        for (const b of this.balls.slice(i + 1)) {
          this.part(a, b);
        }
      });
      for (const b of this.balls) {
        this.keepInside(b);
      }
    }
  }

  private part(a: HeapBall, b: HeapBall): void {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    if (d >= this.r * 2 || d === 0) {
      return;
    }
    const nx = dx / d;
    const ny = dy / d;
    const m = (this.r * 2 - d) / 2;
    a.x -= nx * m;
    a.y -= ny * m;
    b.x += nx * m;
    b.y += ny * m;
    const apart = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (apart < 0) {
      const q = apart * (apart < -60 ? 0.68 : 0.5);
      a.vx += q * nx;
      a.vy += q * ny;
      b.vx -= q * nx;
      b.vy -= q * ny;
    }
  }

  private keepInside(b: HeapBall): void {
    const { r, w, h } = this;
    if (b.y > h - r) {
      b.y = h - r;
      b.vy = b.vy > 90 ? -b.vy * 0.42 : 0;
      b.vx *= 0.985;
    }
    if (b.x < r || b.x > w - r) {
      b.x = b.x < r ? r : w - r;
      b.vx *= -0.5;
    }
  }
}
