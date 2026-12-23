// The person with the phone, drawn in the direction of the walk.

import type { Brush } from "./brush";
import { FLAT, KX, KY, KZ, TAU, type Px } from "./geometry";
import { INK, poly, SHADE, WHITE } from "./shapes";
import type { Story } from "./story";

const SKIN = "#cf8c5e";

/** The coat: one clean shape, lit from the left. */
function paintCoat({ c }: Brush, m: number, [hx, hy]: Px, [sx, sy]: Px): void {
  const [rh, rs] = [0.6 * m, 0.43 * m];
  c.save();
  c.beginPath();
  c.moveTo(hx - rh, hy);
  c.bezierCurveTo(hx - rh, hy - 0.4 * m, sx - rs, sy + 0.3 * m, sx - rs, sy);
  c.arc(sx, sy, rs, Math.PI, TAU);
  c.bezierCurveTo(sx + rs, sy + 0.3 * m, hx + rh, hy - 0.4 * m, hx + rh, hy);
  c.ellipse(hx, hy, rh, rh * 0.42, 0, 0, Math.PI);
  c.fillStyle = WHITE;
  c.fill();
  c.clip();
  poly(
    c,
    [
      [sx + rs * 0.35, sy - rs * 1.2],
      [hx + rh * 0.15, hy + rh],
      [hx + rh * 2, hy + rh],
      [sx + rs * 2, sy - rs * 1.2],
    ],
    "#bccae6",
    false,
  );
  c.restore();
}

export function paintPerson(brush: Brush, me: Story["me"]): void {
  const { c, view } = brush;
  const m = view.big;
  const [fx, fy] = view.at(me);
  const turn = me.a - Math.PI / 2;
  const [ca, sa] = [Math.cos(turn), Math.sin(turn)];
  /** Forward, to the side and up from the feet: into the picture. */
  const on = (f: number, q: number, z: number): Px => {
    const x = f * ca - q * sa;
    const y = f * sa + q * ca;
    return [fx + (x - y) * KX * m, fy + (x + y) * KY * m - z * KZ * m];
  };
  const limb = (points: readonly Px[], width: number, color: string) =>
    brush.stroke(points, color, width * m);
  const ball = (p: Px, r: number, color: string) => brush.disc(p, r * m, color);
  const facesUs = ca + sa > 0;
  // The arm and the leg on the reader's side.
  const near = sa - ca > 0 ? -1 : 1;
  const swing = Math.sin(me.step * 2.6) * 0.62 * Math.min(1, me.moving);

  c.fillStyle = SHADE;
  c.beginPath();
  c.ellipse(fx + m * 0.5, fy + m * 0.1, m * 1.05, m * 0.42, 0.12, 0, TAU);
  c.fill();

  const pack = () => {
    limb([on(-0.5, 0, 1.6), on(-0.48, 0, 2.15)], 0.6, "#22407f");
    limb([on(-0.62, 0, 1.62), on(-0.6, 0, 1.8)], 0.36, "#3a62bd");
  };
  const leg = (q: number, k: number, color: string) => {
    const high = Math.max(0, k) * 0.12;
    const knee = on(k * 0.55 + 0.1, q, 0.75);
    limb([on(0, q, 1.35), knee, on(k, q, 0.16 + high)], 0.36, color);
    limb([on(k, q, 0.12 + high), on(k + 0.28, q, 0.1 + high)], 0.24, WHITE);
  };
  const arm = (q: number, color: string) => {
    const elbow = on(0.32, q * 0.56, 1.75);
    const hand = on(0.86, q * 0.16, 2.02);
    limb([on(0, q * 0.44, 2.28), elbow, hand], 0.25, color);
    ball(on(0.9, q * 0.14, 2.04), 0.13, SKIN);
  };
  const phone = () => {
    const slab = (q: number, a: Px, b: Px) => [
      on(a[0], -q, a[1]),
      on(a[0], q, a[1]),
      on(b[0], q, b[1]),
      on(b[0], -q, b[1]),
    ];
    poly(c, slab(0.25, [0.98, 1.93], [1.1, 2.62]), INK);
    if (!facesUs) {
      poly(c, slab(0.18, [0.99, 2.01], [1.09, 2.54]), "#8fe3ff");
    }
  };
  const reach = () => {
    arm(-near, "#c9d4ea");
    arm(near, "#dbe4f4");
  };

  if (facesUs) {
    pack();
  } else {
    phone();
    reach();
  }
  leg(-near * 0.2, -swing, "#0c1532");
  leg(near * 0.2, swing, "#22315f");
  paintCoat(brush, m, on(0, 0, 1.35), on(0.05, 0, 2.3));
  if (!facesUs) {
    pack();
  }
  limb([on(0.02, 0, 2.6), on(0.06, 0, 3)], 0.26, "#a5663d");
  if (facesUs) {
    ball(on(-0.06, 0, 3.12), 0.42, INK);
    ball(on(0.13, 0, 3), 0.33, SKIN);
    const [bx, by] = on(0.1, 0, 3.12);
    c.beginPath();
    c.arc(bx, by, 0.4 * m, Math.PI * 1.02, Math.PI * 1.98);
    c.fillStyle = INK;
    c.fill();
    reach();
    phone();
  } else {
    ball(on(0.14, 0, 3), 0.34, SKIN);
    ball(on(-0.05, 0, 3.1), 0.41, INK);
  }
}

/**
 * The ring on the ground that says: take me.
 *
 * @param beat 0 to 1, how far it breathes out
 */
export function paintHandle(
  { c, view }: Brush,
  me: Story["me"],
  isHeld: boolean,
  beat: number,
): void {
  const [x, y] = view.at(me);
  const lift = isHeld ? 1 : 0;
  const m = view.big;
  const r = m * (1.75 + beat * 0.14 + lift * 0.5);
  c.beginPath();
  c.ellipse(x, y, r, r * FLAT, 0, 0, TAU);
  c.fillStyle = `rgb(255 255 255 / ${0.3 + lift * 0.3})`;
  c.fill();
  c.strokeStyle = WHITE;
  c.lineWidth = Math.max(2, m * 0.13);
  c.stroke();
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const p = (f: number, q: number): Px => {
      const u = dx * f - dy * q;
      const v = dy * f + dx * q;
      return [x + (u - v) * KX * r, y + (u + v) * KY * r];
    };
    poly(c, [p(1.52, 0), p(1.2, 0.24), p(1.2, -0.24)], WHITE, false);
  }
}
