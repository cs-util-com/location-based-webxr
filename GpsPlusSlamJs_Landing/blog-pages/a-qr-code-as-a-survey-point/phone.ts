// The phone. Its display shows the same place through its own camera.
import { block, clearness, guesses } from "./blocks";
import { box, INK, polygon, SPOT, type Camera, type FlatCamera } from "./pen";
import { CODE, PHONE, STOPS, WALL, type Now, type P2, type P3 } from "./place";
import { BLACK, plinth, wall } from "./wall";

export interface Frame {
  ctx: CanvasRenderingContext2D;
  cam: FlatCamera;
  now: Now;
  /** Pixels per metre. */
  scale: number;
  time: number;
  /** Nothing may sway or pulse. */
  still: boolean;
}

const HALF = 0.047;

function display(f: Frame, ahead: P2, side: P2): void {
  const { ctx, cam, now } = f;
  const { px, py } = now;
  const onGlass = (a: number, b: number): P3 => [
    px - ahead[0] * HALF + side[0] * a,
    py - ahead[1] * HALF + side[1] * a,
    PHONE.z + b,
  ];
  const [hw, hh] = [PHONE.w / 2 - 0.05, PHONE.h / 2 - 0.05];
  const depth = (x: number, y: number): number =>
    (x - px) * ahead[0] + (y - py) * ahead[1];
  const lens: Camera = {
    eye: PHONE.z,
    p([x, y, z]) {
      const d = depth(x, y);
      if (d < 0.15) {
        return null;
      }
      const across = (x - px) * side[0] + (y - py) * side[1];
      return cam.p(
        onGlass((0.86 * across) / d, (0.86 * (z - PHONE.z)) / d - 0.02),
      );
    },
    sees: (nx, ny, x, y) => nx * (px - x) + ny * (py - y) > 0,
  };

  ctx.save();
  polygon(
    ctx,
    cam,
    [onGlass(-hw, hh), onGlass(hw, hh), onGlass(hw, -hh), onGlass(-hw, -hh)],
    { fill: "#fafaf8" },
  );
  ctx.clip();
  polygon(
    ctx,
    cam,
    [onGlass(-1, -0.02), onGlass(1, -0.02), onGlass(1, -2), onGlass(-1, -2)],
    { fill: "#e4e4df" },
  );
  const all = guesses(now, f.time, f.still);
  const seen = [
    { d: depth(now.mx, now.my), draw: () => wall(ctx, lens, now, f.scale) },
    ...STOPS.map((stop, i) => ({
      d: depth(...stop),
      draw: () => {
        plinth(ctx, lens, stop);
        for (const [j, guess] of all.entries()) {
          const alpha = clearness(j, now.doubt);
          if (alpha > 0.02) {
            block(ctx, lens, now, i, guess, alpha);
          }
        }
      },
    })),
  ];
  seen
    .filter(({ d }) => d > 0.5)
    .sort((a, b) => b.d - a.d)
    .forEach(({ draw }) => draw());
  ctx.restore();
}

export function phone(f: Frame): void {
  const { ctx, cam, now } = f;
  const ahead: P2 = [Math.cos(now.turn), Math.sin(now.turn)];
  const side: P2 = [-ahead[1], ahead[0]];
  box(ctx, cam, {
    x: now.px,
    y: now.py,
    z: PHONE.z - PHONE.h / 2,
    w: PHONE.w,
    d: 2 * HALF - 0.004,
    h: PHONE.h,
    turn: Math.atan2(side[1], side[0]),
    tones: BLACK,
  });
  if (cam.sees(-ahead[0], -ahead[1], now.px, now.py)) {
    display(f, ahead, side);
    return;
  }
  // From the front the phone shows its camera.
  const at = (a: number, b: number): P3 => [
    now.px + ahead[0] * HALF + side[0] * a,
    now.py + ahead[1] * HALF + side[1] * a,
    PHONE.z + b,
  ];
  polygon(
    ctx,
    cam,
    [at(-0.07, 0.4), at(0.07, 0.4), at(0.07, 0.54), at(-0.07, 0.54)],
    { fill: SPOT },
  );
}

/** The four corners of the code, seen by the phone. */
export function beams({ ctx, cam, now, scale }: Frame): void {
  if (now.beam < 0.02) {
    return;
  }
  const e = CODE.size / 2;
  const y = now.my + WALL.d / 2 + 0.01;
  const eye: P3 = [
    now.px + Math.cos(now.turn) * 0.05,
    now.py + Math.sin(now.turn) * 0.05,
    PHONE.z + 0.45,
  ];
  const corners: P3[] = [
    [now.mx - e, y, CODE.z - e],
    [now.mx + e, y, CODE.z - e],
    [now.mx + e, y, CODE.z + e],
    [now.mx - e, y, CODE.z + e],
  ];
  ctx.globalAlpha = 0.09 * now.beam;
  for (const [i, corner] of corners.entries()) {
    const next = corners[(i + 1) % 4] ?? corner;
    polygon(ctx, cam, [corner, next, eye], { fill: SPOT });
  }
  ctx.globalAlpha = now.beam;
  ctx.strokeStyle = SPOT;
  ctx.fillStyle = SPOT;
  ctx.lineWidth = Math.max(1.5, scale * 0.028);
  const to = cam.p(eye);
  const k = Math.max(3.5, scale * 0.07);
  for (const [a, b] of corners.map(cam.p)) {
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(to[0], to[1]);
    ctx.stroke();
    ctx.fillRect(a - k, b - k, 2 * k, 2 * k);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = INK;
}
