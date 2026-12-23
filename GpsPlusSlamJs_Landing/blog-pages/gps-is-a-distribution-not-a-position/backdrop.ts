// The park behind the scene. It is painted once and then copied: a coarse
// picture of all of it for camera moves, and a crisp one of what is in view as
// soon as the camera rests.

import type { Brush } from "./brush";
import { Lens } from "./geometry";
import { paintPark, SPAN, type THINGS } from "./park";
import type { SceneName } from "./scenes";
import type { Ink, Rect } from "./shapes";
import type { Story } from "./story";

type Thing = (typeof THINGS)[number];

/** Pixels a metre of the coarse picture. */
const COARSE = 15;

/** A picture of one thing, painted at `s` pixels a metre. */
interface Stamp {
  s: number;
  image: HTMLCanvasElement;
}

function pictureOf(
  w: number,
  h: number,
  paint: (c: Ink) => void,
): HTMLCanvasElement {
  const image = document.createElement("canvas");
  image.width = w;
  image.height = h;
  const c = image.getContext("2d");
  if (c) {
    paint(c);
  }
  return image;
}

export class Backdrop {
  readonly #brush: Brush;
  readonly #coarse: HTMLCanvasElement;
  readonly #stamps = new Map<Thing, Stamp>();
  #crisp: { image: HTMLCanvasElement; scene: SceneName } | null = null;
  #hasLanded = false;

  constructor(brush: Brush) {
    this.#brush = brush;
    const [w, h] = [SPAN.w * COARSE, SPAN.h * COARSE];
    const lens = new Lens(COARSE, -SPAN.x * COARSE, -SPAN.y * COARSE);
    this.#coarse = pictureOf(w, h, (c) => paintPark(c, lens, w, h));
  }

  /** The stage has another size: the crisp picture no longer fits. */
  forget(): void {
    this.#crisp = null;
  }

  /** Clears the stage and lays the park on it. */
  paint({ camera, scene, name }: Story): void {
    const { c, view } = this.#brush;
    const { lens } = view;
    c.clearRect(0, 0, view.w, view.h);
    const [x, y, w] = scene.box;
    const left =
      Math.abs(camera.w - w) + Math.hypot(camera.x - x, camera.y - y);
    this.#hasLanded = left < 0.05;
    if (!this.#hasLanded) {
      const { s, ox, oy } = lens;
      const { x: u, y: v } = SPAN;
      const [pw, ph] = [SPAN.w * s, SPAN.h * s];
      c.drawImage(this.#coarse, u * s + ox, v * s + oy, pw, ph);
      return;
    }
    // Land exactly, so that the crisp picture fits to the pixel.
    Object.assign(camera, { x, y, w });
    view.pointAt(camera);
    if (this.#crisp?.scene !== name) {
      const { width, height } = c.canvas;
      const image = pictureOf(width, height, (ink) => {
        ink.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
        paintPark(ink, lens, view.w, view.h);
      });
      this.#crisp = { image, scene: name };
    }
    c.drawImage(this.#crisp.image, 0, 0, view.w, view.h);
  }

  /** Where a thing is on the stage. */
  boundsOf({ area }: Thing): Rect {
    const { s, ox, oy } = this.#brush.view.lens;
    const [x0, y0, x1, y1] = area;
    return [x0 * s + ox, y0 * s + oy, x1 * s + ox, y1 * s + oy];
  }

  /** Paints a tree or a lamp once more, over what was painted since. */
  again(thing: Thing): void {
    const { c, view } = this.#brush;
    const { image, s: painted } = this.#stampOf(thing);
    const [x, y] = this.boundsOf(thing);
    // While the camera moves the stamp is stretched.
    const f = view.lens.s / painted / view.ratio;
    const snap = (v: number) => Math.round(v * view.ratio) / view.ratio;
    c.drawImage(
      image,
      snap(x) - 2 * f,
      snap(y) - 2 * f,
      image.width * f,
      image.height * f,
    );
  }

  #stampOf(thing: Thing): Stamp {
    const { view } = this.#brush;
    const { s } = view.lens;
    const known = this.#stamps.get(thing);
    const k = known ? s / known.s : 0;
    const isGood = this.#hasLanded ? k === 1 : k <= 1.7 && k >= 0.45;
    if (known && isGood) {
      return known;
    }
    const [x0, y0, x1, y1] = thing.area;
    const px = s * view.ratio;
    const [w, h] = [Math.ceil((x1 - x0) * px), Math.ceil((y1 - y0) * px)];
    const image = pictureOf(w + 4, h + 4, (c) => {
      c.lineCap = c.lineJoin = "round";
      c.setTransform(view.ratio, 0, 0, view.ratio, 2, 2);
      thing.draw(c, new Lens(s, -x0 * s, -y0 * s));
    });
    const stamp = { s, image };
    this.#stamps.set(thing, stamp);
    return stamp;
  }

  /** The picture fades into the page where the words run. */
  melt(): void {
    const { c, view } = this.#brush;
    const { w, h, free } = view;
    const wipe = ([x0, y0, x1, y1]: Rect, area: Rect) => {
      const g = c.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        g.addColorStop(k, `rgb(0 0 0 / ${1 - k * k * (3 - 2 * k)})`);
      }
      c.fillStyle = g;
      c.fillRect(area[0], area[1], area[2] - area[0], area[3] - area[1]);
    };
    c.globalCompositeOperation = "destination-out";
    if (view.isWide) {
      const end = free.x + 190;
      wipe([free.x - 90, 0, end, 0], [0, 0, end, h]);
      wipe([0, h - 24, 0, h - 150], [0, h - 150, w, h]);
    } else {
      wipe([0, h - 38, 0, h - 84], [0, h - 84, w, h]);
    }
    c.globalCompositeOperation = "source-over";
  }
}
