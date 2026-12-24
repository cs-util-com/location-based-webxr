// The wall with the code, and the white bases of the stops.
import { clamp } from "./motion";
import { box, polygon, print, type Camera } from "./pen";
import { CODE, WALL, type Now, type P2 } from "./place";

export const BLACK = ["#4a4a4a", "#0b0b0b", "#2c2c2c"] as const;
const WHITE = ["#ffffff", "#d9d9d4", "#b9b9b3"] as const;

/** Above 0 the print sits on the wall. */
export const onWall = (now: Now): number =>
  clamp(1 - Math.hypot(now.sx, now.sy) / 0.12, 0, 1);

export function dashed(
  ctx: CanvasRenderingContext2D,
  scale: number,
  draw: (width: number) => void,
): void {
  ctx.setLineDash([scale * 0.1, scale * 0.08]);
  draw(Math.max(1.5, scale * 0.03));
  ctx.setLineDash([]);
}

export function wall(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  now: Now,
  scale: number,
): void {
  const { mx, my } = now;
  box(ctx, cam, { x: mx, y: my, z: 0, ...WALL, tones: BLACK });
  const y = my + WALL.d / 2 + 0.004;
  if (onWall(now) > 0) {
    print(ctx, cam, [mx, y, CODE.z], CODE.size);
    return;
  }
  const e = CODE.size / 2;
  dashed(ctx, scale, (width) =>
    polygon(
      ctx,
      cam,
      [
        [mx - e, y, CODE.z - e],
        [mx + e, y, CODE.z - e],
        [mx + e, y, CODE.z + e],
        [mx - e, y, CODE.z + e],
      ],
      { stroke: "#fff", width },
    ),
  );
}

export const plinth = (
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  [x, y]: P2,
): void => box(ctx, cam, { x, y, z: 0, w: 0.8, d: 0.8, h: 0.8, tones: WHITE });
