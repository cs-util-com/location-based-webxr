// What a grip on the paper puppet means: which part a finger is on, how far the
// part turns about its pin, and what a moved pin changes. No page, no pictures.
// Points are parts of the picture's height, x from its middle, y from its top.
import { toCell } from "../theater-skeleton-shared/ground.js";
import { withPoint } from "../theater-skeleton-shared/skeleton.js";

/** Every part that swings: the pin it hangs on, where it ends, and how far it
 *  goes; radians. Much further and the picture shows holes where it was. */
export const PARTS = Object.freeze({
  head: { pin: "neck", end: "crown", most: 0.5, word: "top of the head" },
  armR: { pin: "shoulderR", end: "handR", most: 0.55, word: "hand" },
  armL: { pin: "shoulderL", end: "handL", most: 0.55, word: "hand" },
  legR: { pin: "hipR", end: "footR", most: 0.6, word: "foot" },
  legL: { pin: "hipL", end: "footL", most: 0.6, word: "foot" },
});
/** As `pointsOf` puts a hip above the place where the legs part. */
const HIP_ABOVE = 0.035;
/** The smallest head. */
const HEAD = 0.05;
/** Up to this much of its way a part goes with the finger, then it resists. */
const FREE = 0.7;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Which part is at `point`, or within `reach` of it: a name of `PARTS`,
 *  `"body"`, or `null` beside the figure. */
export function partAt(ground, { winner, regions, robe }, points, point, reach) {
  const { w, h, solid } = ground;
  const [px, py] = toCell(ground, point);
  let best = null;
  let least = reach * h;
  for (let y = Math.max(0, Math.floor(py - least)); y <= Math.min(h - 1, py + least); y++) {
    for (let x = Math.max(0, Math.floor(px - least)); x <= Math.min(w - 1, px + least); x++) {
      const far = Math.max(0, Math.hypot(x + 0.5 - px, y + 0.5 - py) - 0.71);
      if (solid[y * w + x] && (best === null || far < least)) [best, least] = [y * w + x, far];
    }
  }
  if (best === null) return null;
  const region = regions[winner[best]];
  // A robe has no legs of its own: its hem swings with the feet.
  if (robe && region === "trunk" && best / w / h > points.hipR[1]) return point[0] < (points.hipR[0] + points.hipL[0]) / 2 ? "legR" : "legL";
  return region === "trunk" ? "body" : region;
}

/** The turn about `pivot` that takes `from` to `to`, to the left as it is seen. */
export function turnOf([x, y], from, to) {
  const turn = Math.atan2(from[1] - y, from[0] - x) - Math.atan2(to[1] - y, to[0] - x);
  return Math.atan2(Math.sin(turn), Math.cos(turn));
}

/** A turn that follows the finger and gets harder towards its end. */
export function heldBack(turn, most) {
  const free = FREE * most;
  const over = Math.abs(turn) - free;
  return over <= 0 ? turn : Math.sign(turn) * (free + (most - free) * (1 - Math.exp(-over / (most - free))));
}

/** One moment of a part that was let go and swings out on its pin. */
export function swing({ angle, speed }, dt, { pull = 170, drag = 7 } = {}) {
  let [a, v] = [angle, speed];
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 240) {
    const s = Math.min(left, 1 / 240);
    v += (-pull * a - drag * v) * s;
    a += v * s;
  }
  return Math.abs(a) < 0.002 && Math.abs(v) < 0.02 ? { angle: 0, speed: 0 } : { angle: a, speed: v };
}

/** The skeleton with a pin, or the end of a part, at `point`. `all` are its
 *  points with those nobody marked; `half` is half the width of the picture. */
export function movedTo(skeleton, all, name, [x, y], half) {
  const point = [clamp(x, -half, half), clamp(y, 0, 1)];
  if (name === "neck") point[1] = clamp(point[1], all.crown[1] + HEAD, 1);
  if (name === "crown") point[1] = clamp(point[1], 0, all.neck[1] - HEAD);
  let next = withPoint(skeleton, name, point);
  if (name.startsWith("foot") || name.startsWith("hip")) {
    // Both pins stay where they are seen, unless it is the one that moves.
    for (const hip of ["hipR", "hipL"]) if (hip !== name) next = withPoint(next, hip, all[hip]);
  }
  if (name.startsWith("hip")) {
    const { hipR, hipL } = next.points;
    next = withPoint(next, "crotch", [(hipR[0] + hipL[0]) / 2, Math.min(1, (hipR[1] + hipL[1]) / 2 + HIP_ABOVE)]);
  }
  return next;
}
