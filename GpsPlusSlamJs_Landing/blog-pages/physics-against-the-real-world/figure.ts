// What all scenes share: a canvas that is drawn only while it is on screen and
// only when something changed.

import { context2d } from "./dom";

const figures: Figure[] = [];
let running = false;
let last = 0;

/**
 * The reader asked for less motion: every scene shows its end state. Read once,
 * see the sidecar.
 */
export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

export abstract class Figure {
  protected readonly ctx: CanvasRenderingContext2D;
  /** size in CSS pixels; 0 until the canvas is laid out */
  protected w = 0;
  protected h = 0;
  /** canvas pixels per CSS pixel */
  protected density = 1;
  protected seenOnce = false;
  private visible = false;
  private dirty = true;

  constructor(
    protected readonly root: HTMLElement,
    protected readonly canvas: HTMLCanvasElement,
  ) {
    this.ctx = context2d(canvas);
    figures.push(this);
    new IntersectionObserver(
      (entries) => {
        this.visible = entries.at(-1)?.isIntersecting ?? false;
        if (this.visible) {
          wake();
        }
      },
      { rootMargin: "40px" },
    ).observe(canvas);
    new IntersectionObserver(
      (entries, observer) => {
        if (!entries.at(-1)?.isIntersecting) {
          return;
        }
        observer.disconnect();
        this.seenOnce = true;
        this.onFirstSeen();
        this.touch();
      },
      { threshold: 0.55 },
    ).observe(canvas);
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  /** The canvas has a new size: point the camera. */
  protected abstract layout(): void;
  /** Moves on by `dt` seconds; false when nothing moves any more. */
  protected abstract tick(dt: number): boolean;
  protected abstract paint(): void;
  /** Most of the canvas is on screen for the first time. */
  protected abstract onFirstSeen(): void;

  private resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) {
      return;
    }
    this.density = Math.min(devicePixelRatio || 1, w > 700 ? 1.5 : 2);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * this.density);
    this.canvas.height = Math.round(h * this.density);
    this.layout();
    this.dirty = false;
    this.paint();
    // Now it covers the still picture behind it.
    this.canvas.classList.add("drawn");
    wake();
  }

  /** Something changed: draw again. */
  protected touch(): void {
    this.dirty = true;
    wake();
  }

  /** Returns whether it wants another picture. */
  advance(dt: number): boolean {
    if (!this.visible || !this.w) {
      return false;
    }
    const moving = this.tick(dt);
    if (moving || this.dirty) {
      this.dirty = false;
      this.paint();
    }
    return moving;
  }
}

function wake(): void {
  if (running) {
    return;
  }
  running = true;
  last = performance.now();
  requestAnimationFrame(loop);
}

function loop(now: number): void {
  const dt = Math.min(Math.max(now - last, 0) / 1000, 0.05);
  last = now;
  // Every scene has its turn, also after one that still moves.
  running = figures.map((f) => f.advance(dt)).some(Boolean);
  if (running) {
    requestAnimationFrame(loop);
  }
}
