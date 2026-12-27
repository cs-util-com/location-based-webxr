// The balls that fell out of the room wait at the paragraph that explains why.

import { context2d, part } from "./dom";
import { still } from "./figure";
import { Heap } from "./heap";
import { drawBall } from "./page-balls";

function wordsFor(n: number): string {
  if (n === 0) {
    return "No ball has been lost up there so far.";
  }
  return n === 1
    ? "This is the ball that nothing caught."
    : `These are the ${n} balls that nothing caught.`;
}

export class Lost {
  private count = 0;
  private visible = false;
  private running = false;
  private density = 1;
  private heap: Heap | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly caption: HTMLElement;

  constructor(root: HTMLElement) {
    this.canvas = part(root, "canvas");
    this.ctx = context2d(this.canvas);
    this.caption = part(root, "span");
    new IntersectionObserver(
      (entries) => {
        this.visible = entries.at(-1)?.isIntersecting ?? false;
        if (this.visible) {
          this.show(still);
        }
      },
      { threshold: 0.4 },
    ).observe(this.canvas);
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    this.canvas.addEventListener("click", (e) => {
      if (still) {
        return;
      }
      const r = this.canvas.getBoundingClientRect();
      this.heap?.kick(e.clientX - r.left, e.clientY - r.top);
      this.run();
    });
  }

  /** One more ball that nothing caught. */
  add(): void {
    this.count++;
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) {
      return;
    }
    this.density = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = w * this.density;
    this.canvas.height = h * this.density;
    const first = this.heap === null;
    this.heap = new Heap(w, h);
    if (this.visible) {
      this.show(still || !first);
    }
  }

  private show(atOnce: boolean): void {
    this.caption.textContent = wordsFor(this.count);
    this.heap?.fill(this.count, atOnce);
    this.draw();
    if (!still) {
      this.run();
    }
  }

  private draw(): void {
    const { ctx, heap } = this;
    ctx.setTransform(this.density, 0, 0, this.density, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (const b of heap?.balls ?? []) {
      drawBall(ctx, b.x, b.y, heap!.r - 0.5, b.turn);
    }
  }

  private run(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    let last = performance.now();
    const loop = (now: number): void => {
      const busy = this.heap?.advance(Math.max(0, now - last) / 1000) ?? false;
      last = now;
      this.draw();
      this.running = busy && this.visible;
      if (this.running) {
        requestAnimationFrame(loop);
      }
    };
    requestAnimationFrame(loop);
  }
}
