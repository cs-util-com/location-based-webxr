// The whole picture, from the ground up.
import { block, clearness, guesses } from "./blocks";
import { clamp } from "./motion";
import {
  atHeight,
  FLOOR,
  INK,
  polygon,
  print,
  rectangle,
  sides,
  SPOT,
} from "./pen";
import { beams, phone, type Frame } from "./phone";
import { CODE, FIXES, START, STOPS, WALK, WALL, type P2 } from "./place";
import { dashed, onWall, plinth, wall } from "./wall";

interface Ring {
  fill?: string;
  stroke?: string;
  width?: number;
}

/** A circle on the ground. Round means GPS on this page, square the code. */
function round(f: Frame, x: number, y: number, r: number, look: Ring): void {
  const { ctx, cam, scale, now } = f;
  const [a, b] = cam.p([x, y, 0]);
  ctx.beginPath();
  ctx.ellipse(a, b, r * scale, r * scale * Math.sin(now.el), 0, 0, 7);
  if (look.fill !== undefined) {
    ctx.fillStyle = look.fill;
    ctx.fill();
  }
  if (look.stroke !== undefined) {
    ctx.strokeStyle = look.stroke;
    ctx.lineWidth = look.width ?? 2;
    ctx.stroke();
  }
}

function shadow(f: Frame, at: P2, w: number, d: number, h: number): void {
  const look = { fill: "#dbdbd6" };
  const base = rectangle(...at, w, d);
  const thrown = (p: P2): P2 => [p[0] + h * 0.55, p[1] - h * 0.22];
  for (const [a, b] of sides(base)) {
    const strip = atHeight([a, b, thrown(b), thrown(a)], 0);
    polygon(f.ctx, f.cam, strip, look);
  }
  polygon(f.ctx, f.cam, atHeight(base.map(thrown), 0), look);
}

/** Lines one metre apart, and the white path. */
function ground(f: Frame): void {
  const { ctx, cam } = f;
  ctx.strokeStyle = "#e5e5e0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = -9; i <= 16; i++) {
    ctx.moveTo(...cam.p([i, -9, 0]));
    ctx.lineTo(...cam.p([i, 16, 0]));
    ctx.moveTo(...cam.p([-9, i, 0]));
    ctx.lineTo(...cam.p([16, i, 0]));
  }
  ctx.stroke();
  const path = (x: number, y: number, w: number, d: number): void =>
    polygon(ctx, cam, atHeight(rectangle(x + w / 2, y + d / 2, w, d), 0), {
      fill: "#fff",
    });
  path(-0.1, 0.13, 1, 3.17);
  path(-0.1, 2.3, 12.1, 1);
}

/** GPS positions that gather along the walk, and rings around the phone. */
function fixes(f: Frame, shown: number): void {
  const { ctx, cam, now, scale, time, still } = f;
  if (now.walk <= 0.01) {
    return;
  }
  ctx.globalAlpha = now.walk * shown;
  for (const [t, off] of FIXES) {
    const k = clamp((now.fix - t) * 14, 0, 1);
    if (k > 0) {
      round(f, START[0] + t * WALK, START[1] + off, 0.11 * k, { fill: INK });
    }
  }
  ctx.globalAlpha *= clamp((now.fix - 0.2) * 8, 0, 1);
  ctx.fillStyle = INK;
  ctx.font = `700 ${Math.max(15, scale * 0.3)}px 'Helvetica Neue', Helvetica, Arial, Roboto, sans-serif`;
  ctx.fillText("GPS", ...cam.p([START[0] + 0.9, START[1] + 1.05, 0]));
  ctx.globalAlpha = now.walk * shown * now.ring;
  const p = still ? 0.5 : (time * 0.55) % 1;
  const away = clamp((now.fix - 0.08) * 8, 0, 1);
  round(f, now.px, now.py, 0.3 + 1.1 * p, {
    stroke: `rgb(11 11 11 / ${(1 - p) * 0.8 * away})`,
    width: 2.5,
  });
}

/** Under the phone. Round: somewhere in here. Square: exactly here. */
function whereabouts(f: Frame, shown: number): void {
  const { ctx, cam, now, time, still } = f;
  const { doubt } = now;
  if (doubt > 0.01) {
    const pulse = still ? 0 : Math.sin(time * 1.7) * 0.07;
    round(f, now.px, now.py, (2 + pulse) * doubt, {
      fill: `rgb(11 11 11 / ${0.07 * doubt})`,
      stroke: `rgb(11 11 11 / ${0.55 * doubt})`,
    });
  }
  fixes(f, shown);
  if (doubt < 0.99) {
    const measured = clamp(1 - Math.hypot(now.mx, now.my) * 2, 0, 1);
    ctx.globalAlpha = (1 - doubt) * shown * measured;
    const mark = atHeight(rectangle(now.px, now.py, 0.9, 0.9), 0);
    polygon(ctx, cam, mark, { fill: SPOT });
  }
}

/** Everything that stands, the farthest first. */
function standing(f: Frame, shown: number): void {
  const { ctx, cam, now, scale } = f;
  const things = [
    {
      near: cam.near(now.mx, now.my),
      draw: () => wall(ctx, cam, now, scale),
    },
  ];
  if (shown > 0.02) {
    const all = guesses(now, f.time, f.still);
    for (const [i, stop] of STOPS.entries()) {
      things.push({
        near: cam.near(...stop),
        draw: () => {
          ctx.globalAlpha = shown;
          plinth(ctx, cam, stop);
          ctx.globalAlpha = 1;
        },
      });
      for (const [j, guess] of all.entries()) {
        const alpha = clearness(j, now.doubt);
        if (alpha > 0.02) {
          things.push({
            near: cam.near(stop[0] + guess[0], stop[1] + guess[1]) + 0.05,
            draw: () => block(ctx, cam, now, i, guess, alpha * shown),
          });
        }
      }
    }
    const near = cam.near(now.px, now.py);
    things.push({ near: near - 0.3, draw: () => beams(f) });
    if (shown > 0.5) {
      things.push({ near, draw: () => phone(f) });
    }
  }
  for (const thing of things.sort((a, b) => a.near - b.near)) {
    thing.draw();
  }
}

/** The loose print in the reader's hand, parallel to the screen. */
function loose(f: Frame, lift: number): void {
  const { ctx, cam, now } = f;
  if (onWall(now) > 0) {
    return;
  }
  const [c, n] = [Math.cos(now.az), Math.sin(now.az)];
  const [sin, cos] = [Math.sin(now.el), Math.cos(now.el)];
  const x = now.mx + now.sx * c + now.sy * n * sin;
  const y = now.my + WALL.d / 2 + now.sx * n - now.sy * c * sin;
  const z = CODE.z + now.sy * cos;
  const e = CODE.size / 2;
  ctx.globalAlpha = 0.16;
  polygon(
    ctx,
    cam,
    [
      [x - e + lift, y, z - e - lift],
      [x + e + lift, y, z - e - lift],
      [x + e + lift, y, z + e - lift],
      [x - e + lift, y, z + e - lift],
    ],
    { fill: INK },
  );
  ctx.globalAlpha = 1;
  print(ctx, cam, [x, y, z], CODE.size);
}

/** Draws one picture; `lift` is how far the print is held off the wall. */
export function draw(f: Frame, size: P2, lift: number): void {
  const { ctx, cam, now, scale } = f;
  const shown = 1 - now.front;
  ctx.globalAlpha = 1;
  ctx.fillStyle = FLOOR;
  ctx.fillRect(0, 0, ...size);
  ctx.globalAlpha = shown;
  ground(f);
  shadow(f, [now.mx, now.my], WALL.w, WALL.d, WALL.h * 0.7);
  for (const stop of STOPS) {
    shadow(f, stop, 0.8, 0.8, 1.1);
  }
  // The measured place stays where it is when the wall is gone.
  if (Math.hypot(now.mx, now.my) > 0.05) {
    dashed(ctx, scale, (width) =>
      polygon(ctx, cam, atHeight(rectangle(0, 0, WALL.w, WALL.d + 0.1), 0), {
        stroke: INK,
        width,
      }),
    );
  }
  whereabouts(f, shown);
  ctx.globalAlpha = 1;
  standing(f, shown);
  loose(f, lift);
}
