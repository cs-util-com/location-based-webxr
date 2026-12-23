// The pins: everything GPS says. A round head on a thin stem, lit from the
// left. Every size of pin is painted once onto one sheet and then only copied,
// so that some hundreds of them stay smooth on a phone.

import type { Brush } from "./brush";
import { KZ, TAU, type Point } from "./geometry";
import { GPS_RED, SHADE, WHITE, type Ink } from "./shapes";

const TONES = [
  ["#ffa085", "#f27a58"],
  ["#ff7d59", "#e9532f"],
  ["#ff6238", GPS_RED],
] as const;
/** From a faint pin to a clear one. */
export type Tone = 0 | 1 | 2;

const SHEET = { w: 2048, h: 1024 };

/** The sizes of a pin in the picture, in pixels. */
interface Shape {
  up: number;
  head: number;
  stem: number;
  tone: Tone;
  rim: number;
}
interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The foot of the pin in the cell, in pixels of the page. */
  left: number;
  foot: number;
}

function paintPin(
  c: Ink,
  x: number,
  y: number,
  { up, head: r, stem: w, tone, rim }: Shape,
  thin: number,
): void {
  const [light, base] = TONES[tone];
  const disc = (dx: number, dy: number, q: number, color: string) => {
    c.beginPath();
    c.arc(x + dx, y - up + dy, q, 0, TAU);
    c.fillStyle = color;
    c.fill();
  };
  if (up > r) {
    const cast = up * 0.3;
    c.fillStyle = SHADE;
    c.beginPath();
    c.ellipse(x + cast / 2, y + cast * 0.14, cast / 2 + w, w, 0.27, 0, TAU);
    c.fill();
    const seen = c.globalAlpha;
    c.globalAlpha = seen * thin;
    const [top, stem] = [y - up + r, up - r];
    if (rim) {
      c.fillStyle = WHITE;
      c.fillRect(x - w / 2 - rim, top, w + rim * 2, stem + rim);
    }
    c.fillStyle = base;
    c.fillRect(x - w / 2, top, w, stem);
    c.globalAlpha = seen;
  }
  if (rim) {
    disc(0, 0, r + rim, WHITE);
  }
  disc(0, 0, r, base);
  c.save();
  c.beginPath();
  c.arc(x, y - up, r, 0, TAU);
  c.clip();
  disc(-r * 0.42, -r * 0.42, r * 0.95, light);
  c.restore();
}

/** `h` and `z` are metres, `head` and `stem` pixels. */
export type PlacePin = (
  p: Point,
  size: { h: number; head: number; stem: number },
  look: {
    tone: Tone;
    z?: number;
    rim?: number;
    /** Opacity of the stem, 0 to 1. */
    thin?: number;
  },
) => void;

export function createPins({ c: ctx, view }: Brush): PlacePin {
  const sheet = document.createElement("canvas");
  const ink = sheet.getContext("2d");
  const cells = new Map<string, Cell>();
  const pen = { x: 0, y: 0, row: 0, ratio: 0 };

  function cellOf(shape: Shape): Cell {
    const { up, head: r, stem: w, rim } = shape;
    const key = [up, r, w, shape.tone, rim].join();
    const d = view.ratio;
    const known = d === pen.ratio && cells.get(key);
    if (known) {
      return known;
    }
    const left = r + rim + 2;
    const cw = Math.ceil((left + Math.max(left, up * 0.3 + w + 2)) * d);
    const ch = Math.ceil((up + r + rim + 4 + up * 0.06 + r + rim) * d);
    if (pen.x + cw > SHEET.w) {
      pen.x = 0;
      pen.y += pen.row;
      pen.row = 0;
    }
    if (d !== pen.ratio || pen.y + ch > SHEET.h) {
      sheet.width = SHEET.w;
      sheet.height = SHEET.h;
      cells.clear();
      Object.assign(pen, { x: 0, y: 0, row: 0, ratio: d });
    }
    const foot = up + r + rim + 1;
    if (ink) {
      ink.setTransform(d, 0, 0, d, pen.x, pen.y);
      paintPin(ink, left, foot, shape, 1);
    }
    const cell = { x: pen.x, y: pen.y, w: cw, h: ch, left, foot };
    cells.set(key, cell);
    pen.x += cw + 2;
    pen.row = Math.max(pen.row, ch + 2);
    return cell;
  }

  return (p, { h, head, stem }, { tone, z = 0, rim = 0, thin = 1 }) => {
    const [x, y] = view.at(p, z);
    // Rounded, so that few sizes are enough.
    const shape: Shape = {
      up: Math.round(h * KZ * view.lens.s),
      head: Math.max(1, Math.round(head * 2) / 2),
      stem: Math.round(stem * 4) / 4,
      tone,
      rim,
    };
    if (thin < 1) {
      paintPin(ctx, x, y, shape, thin);
      return;
    }
    const cell = cellOf(shape);
    const d = view.ratio;
    const snap = (v: number) => Math.round(v * d) / d;
    ctx.drawImage(
      sheet,
      cell.x,
      cell.y,
      cell.w,
      cell.h,
      snap(x - cell.left),
      snap(y - cell.foot),
      cell.w / d,
      cell.h / d,
    );
  };
}

/** The colour of a pin of the field: the higher, the clearer. */
export const toneOf = (k: number): Tone => (k > 0.4 ? 2 : k > 0.12 ? 1 : 0);
