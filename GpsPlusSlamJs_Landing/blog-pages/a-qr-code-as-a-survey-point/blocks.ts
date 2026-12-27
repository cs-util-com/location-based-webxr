// The orange blocks: where the phone puts the three stops of the tour.
import { clamp, mix } from "./motion";
import { box, polygon, type Camera } from "./pen";
import { runs } from "./code";
import { DOUBT, STOPS, type Now, type P3 } from "./place";

const ORANGE = ["#ff8a4a", "#ff5a00", "#c94400"] as const;
const DIGITS: readonly (readonly string[])[] = [
  ["###.", "###.", ".##.", ".##.", ".##.", "####", "####"],
  ["#####", "#####", "...##", "#####", "##...", "#####", "#####"],
  ["#####", "#####", "...##", ".####", "...##", "#####", "#####"],
];
const CELL = 0.068;

/**
 * The placements the phone holds possible: shift and turn. All of them are the
 * true one once it knows its place.
 */
export function guesses(now: Now, time: number, still: boolean): P3[] {
  const sway = still ? 0 : 0.16;
  const twist = still ? 0 : 0.04;
  const k = now.doubt;
  return DOUBT.map(([x, y, turn], i) => [
    (x + Math.sin(time * 0.8 + i * 2.1) * sway) * k + now.mx,
    (y + Math.cos(time * 0.65 + i * 1.4) * sway) * k + now.my,
    (turn + Math.sin(time * 0.5 + i) * twist) * k,
  ]);
}

/** How clearly guess `i` is drawn. In the end only the first is left. */
export function clearness(i: number, doubt: number): number {
  const k = clamp(doubt * 1.6, 0, 1);
  return i === 0 ? mix(1, 0.34, k) : Math.min(k, 0.34);
}

/** One block with its number, as one guess places it. */
export function block(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  now: Now,
  stop: number,
  [ox, oy, turn]: P3,
  alpha: number,
): void {
  const [sx, sy] = STOPS[stop] ?? [0, 0];
  const [dx, dy] = [sx - now.px, sy - now.py];
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  // The phone turns the whole place around itself.
  const x = now.px + dx * c - dy * n + ox;
  const y = now.py + dx * n + dy * c + oy;
  ctx.globalAlpha = alpha;
  box(ctx, cam, { x, y, z: 0.8, w: 0.8, d: 0.8, h: 0.72, turn, tones: ORANGE });
  if (cam.sees(-n, c, x - n * 0.4, y + c * 0.4)) {
    for (const [r, row] of (DIGITS[stop] ?? []).entries()) {
      const z = 1.16 + (3.5 - r) * CELL;
      const at = (u: number, v: number): P3 => {
        const a = (u - row.length / 2) * CELL;
        return [x + a * c - 0.402 * n, y + a * n + 0.402 * c, v];
      };
      const low = z - CELL * 1.03;
      for (const [from, to] of runs(row)) {
        polygon(
          ctx,
          cam,
          [at(from, z), at(to, z), at(to, low), at(from, low)],
          {
            fill: "#fff",
          },
        );
      }
    }
  }
  ctx.globalAlpha = 1;
}
