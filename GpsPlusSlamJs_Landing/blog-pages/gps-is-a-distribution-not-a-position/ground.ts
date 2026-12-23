// What lies flat on the ground or runs through the air: tracks, frames, fans
// and signals.

import { DARK, FONT, type Brush } from "./brush";
import { toPark } from "./fit";
import {
  clamp,
  dist,
  FLAT,
  item,
  KX,
  KY,
  mix,
  TAU,
  toGround,
  V,
  type Pair,
  type Point,
  type Px,
} from "./geometry";
import { HALL } from "./park";
import { ODD } from "./scenes";
import { INK, poly, WHITE } from "./shapes";
import { paintSatellite } from "./signs";
import { TRUE_TURN, type Story } from "./story";

export function paintFootprints(brush: Brush, { foot, me }: Story): void {
  const { big, enlarged } = brush.view;
  for (let i = 2; i < foot.length; i += 3) {
    const [a, b] = [item(foot, i - 1), item(foot, i)];
    if (dist(b, me) < 0.8) {
      continue;
    }
    const way = Math.atan2(b.y - a.y, b.x - a.x);
    const [c, s] = [Math.cos(way), Math.sin(way)];
    const side = (i % 2 ? 0.2 : -0.2) * enlarged;
    const long = 0.17 * enlarged;
    const [x, y] = [b.x - s * side, b.y + c * side];
    const step = [V(x - c * long, y - s * long), V(x + c * long, y + s * long)];
    brush.line(step, INK, big * 0.17);
  }
}

export function paintWorldFrame(brush: Brush): void {
  const { c, view } = brush;
  const corners = [
    view.planAt(0, 0),
    view.planAt(view.w, 0),
    view.planAt(0, view.h),
    view.planAt(view.w, view.h),
  ];
  const range = (k: "x" | "y") => {
    const values = corners.map((q) => q[k]);
    const from = Math.ceil(Math.min(...values) / 5) * 5;
    return [from, Math.max(...values)] as const;
  };
  const [[x0, x1], [y0, y1]] = [range("x"), range("y")];
  c.beginPath();
  for (let x = x0; x < x1; x += 5) {
    c.moveTo(...view.at(V(x, y0 - 5)));
    c.lineTo(...view.at(V(x, y1)));
  }
  for (let y = y0; y < y1; y += 5) {
    c.moveTo(...view.at(V(x0 - 5, y)));
    c.lineTo(...view.at(V(x1, y)));
  }
  c.strokeStyle = "rgb(255 255 255 / 34%)";
  c.lineWidth = view.isWide ? 1.5 : 1.2;
  c.stroke();
  // North lies up to the left.
  const [x, y] = [view.free.x + (view.isWide ? 164 : 34), view.free.y + 32];
  const n = (k: number, q: number): Px => [
    x - k * KX - q * KX,
    y - k * KY + q * KY,
  ];
  brush.stroke([n(-16, 0), n(16, 0)], WHITE, 4);
  poly(c, [n(30, 0), n(13, 9), n(13, -9)], WHITE, false);
  c.fillStyle = WHITE;
  c.font = `800 14px ${FONT}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("N", x - 6, y - 24);
}

const SHEET_CORNERS: readonly Pair[] = [
  [-3, -3],
  [3, -3],
  [3, 3],
  [-3, 3],
];
const ARROW: readonly Pair[] = [
  [-0.17, 0],
  [-0.17, -3.7],
  [-0.62, -3.7],
  [0, -5],
  [0.62, -3.7],
  [0.17, -3.7],
  [0.17, 0],
];

/** The phone's own frame: a sheet with its own grid and its own "ahead". */
export function paintSheet(brush: Brush, { pose, layers }: Story): void {
  brush.faded(layers.frame, () => {
    const { c, view } = brush;
    const q = (x: number, y: number, z = 0.3) =>
      view.at(toPark(V(x, y), pose), z);
    const o = toGround(pose.shift);
    // The edges that face the reader.
    SHEET_CORNERS.forEach((a, i) => {
      const b = item(SHEET_CORNERS, (i + 1) % 4);
      const half = V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const mid = toGround(toPark(half, pose));
      const n = V(mid.x - o.x, mid.y - o.y);
      if (n.x + n.y <= 0) {
        return;
      }
      const side = n.y > n.x ? "#dfe8f8" : "#a9bbe0";
      poly(c, [q(...a, 0), q(...b, 0), q(...b), q(...a)], side, false);
    });
    const top = SHEET_CORNERS.map((a) => q(...a));
    poly(c, top, "rgb(255 255 255 / 55%)", false);
    c.beginPath();
    for (let i = -3; i <= 3; i++) {
      c.moveTo(...q(i, -3));
      c.lineTo(...q(i, 3));
      c.moveTo(...q(-3, i));
      c.lineTo(...q(3, i));
    }
    c.strokeStyle = "rgb(47 95 232 / 55%)";
    c.lineWidth = 1;
    c.stroke();
    poly(
      c,
      ARROW.map((a) => q(...a)),
      WHITE,
    );
    const [x, y] = q(0, 0);
    c.beginPath();
    c.ellipse(x, y, 6, 6 * FLAT, 0, 0, TAU);
    c.fillStyle = WHITE;
    c.fill();
  });
}

/** The turns the readings still allow. */
export function paintFan(brush: Brush, { pose, fit, layers }: Story): void {
  const o = pose.shift;
  const ahead = pose.turn - Math.PI / 2;
  const open = fit.spread;
  brush.faded(layers.fan, () => {
    const { c, view } = brush;
    c.beginPath();
    if (open < 3.1) {
      c.moveTo(...view.at(o));
    }
    for (let i = 0; i <= 48; i++) {
      const a = ahead - open + (open * 2 * i) / 48;
      c.lineTo(...view.at(V(o.x + Math.cos(a) * 7, o.y + Math.sin(a) * 7)));
    }
    c.closePath();
    c.fillStyle = "rgb(255 255 255 / 26%)";
    c.fill();
    c.strokeStyle = "rgb(255 255 255 / 80%)";
    c.lineWidth = 2;
    c.stroke();
  });
}

/** Where the phone's frame lay before it was turned and shifted. */
export const oddPlace = ({ origin }: Story): Point =>
  V(origin.x + ODD.x, origin.y + ODD.y);

/** The turn and the shift that brought the two frames together. */
export function paintShift(brush: Brush, story: Story): void {
  const { pose, layers } = story;
  const ahead = pose.turn - Math.PI / 2;
  brush.faded(layers.shift, () => {
    const was = TRUE_TURN + ODD.turn - Math.PI / 2;
    brush.line([oddPlace(story), pose.shift], INK, 5, [1, 9]);
    const from = Math.min(was, ahead);
    const { x, y } = pose.shift;
    const arc = Array.from({ length: 25 }, (_, i) => {
      const w = mix(from, was, i / 24);
      return V(x + Math.cos(w) * 5.3, y + Math.sin(w) * 5.3);
    });
    brush.line(arc, INK, 4);
  });
}

/** The walk as the phone tracked it. */
export function paintTrack(brush: Brush, story: Story): void {
  const { foot, me, pose, layers } = story;
  if (foot.length < 4) {
    return;
  }
  const { c, view } = brush;
  const points = [...foot, me].map((q) =>
    view.at(toPark(story.toLocal(q), pose), 0.3),
  );
  const w = clamp(view.lens.s * 0.36, 5, 11);
  brush.faded(layers.phone, () => {
    brush.stroke(points, INK, w + 4);
    brush.stroke(points, WHITE, w);
    c.beginPath();
    c.ellipse(...item(points, points.length - 1), w, w * 0.7, 0, 0, TAU);
    c.fillStyle = WHITE;
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 2.5;
    c.stroke();
  });
}

/** The signal that arrives by way of the glass front. */
export function paintRays(brush: Brush, story: Story, isStill: boolean): void {
  if (!story.isNearGlass) {
    return;
  }
  const { c, view } = brush;
  const { me, layers, t } = story;
  const near = layers.rays * clamp((9 - (HALL.x - me.x)) / 2.5, 0, 1);
  const hit = V(HALL.x, me.y - 0.75 * (HALL.x - me.x));
  const via = view.at(hit, 5.4);
  const f = view.free;
  const m = view.big * 0.9;
  const [sx, sy] = view.at(V(hit.x - 17, hit.y - 13), 17);
  const from: Px = [Math.max(sx, f.x + m * 2), Math.max(sy, f.y + m * 1.6)];
  const width = view.isWide ? 5 : 4;
  brush.faded(near, () => {
    const path = [from, via, view.at(me, 2.4 * view.enlarged)];
    brush.stroke(path, "rgb(255 255 255 / 65%)", width);
    c.lineDashOffset = isStill ? 0 : -t * 48;
    brush.stroke(path, INK, width, [1, width * 3]);
    c.lineDashOffset = 0;
    brush.disc(via, 6, INK);
    paintSatellite(brush, from);
  });
  const half: Px = [mix(from[0], via[0], 0.4), mix(from[1], via[1], 0.4)];
  brush.name("signal, off the glass", half, [8, -26], DARK, near);
}
