// What the one handle does in each scene, and how a scene shows its gesture
// until somebody takes over. Nothing here knows about the page.
import { clamp, ease, mix } from "./motion";
import { HOME, START, WALK, type P2, type SceneName } from "./place";

/** What the reader, or the demonstration, has set. */
export interface Wishes {
  /** The print is on the wall. */
  on: boolean;
  sheet: P2;
  /** The phone around the code: angle and distance. */
  orbit: P2;
  /** How far along the path, 0 to 1. */
  walked: number;
  /** How far the wall stands from its measured place. */
  moved: P2;
}

export const firstWishes = (): Wishes => ({
  on: false,
  sheet: HOME,
  orbit: [-0.45, 2.7],
  walked: 0.55,
  moved: [1.25, -0.95],
});

/**
 * How long each demonstration runs, in seconds: two to three rounds. Each ends
 * where the scene says most: the code off, the phone far away, the wall moved.
 */
export const DEMO_SECONDS: Readonly<Record<SceneName, number>> = {
  lost: 16,
  look: 17,
  walk: 10 * Math.PI,
  move: 15,
  real: 0,
};

function hangUp(t: number): Partial<Wishes> {
  const c = t % 8;
  let k = 0;
  if (c >= 1.8 && c < 6.6) {
    k = c < 3 ? ease((c - 1.8) / 1.2) : 1;
  }
  return { on: k === 1, sheet: [mix(HOME[0], 0, k), mix(HOME[1], 0, k)] };
}

function pushWall(t: number): Partial<Wishes> {
  const c = (t % 6) / 6;
  let k = 1;
  if (c < 0.4) {
    k = ease(clamp((c - 0.15) / 0.25, 0, 1));
  } else if (c >= 0.8) {
    k = 1 - ease((c - 0.8) / 0.2);
  }
  return { moved: [1.25 * k, -0.95 * k] };
}

/** The gesture of a scene, `t` seconds after it came on. */
export function demo(scene: SceneName, t: number): Partial<Wishes> {
  const u = Math.min(t, DEMO_SECONDS[scene]);
  switch (scene) {
    case "lost":
      return hangUp(u);
    case "look":
      return {
        orbit: [Math.sin(u * 0.75) * 0.72, 2.75 + Math.sin(u * 0.5) * 0.35],
      };
    case "walk":
      return { walked: 0.5 - 0.5 * Math.cos(u * 0.5) };
    case "move":
      return pushWall(u);
    case "real":
      return {};
  }
}

/** Where the things of the scene should be. */
export interface Goal {
  on: boolean;
  sheet: P2;
  phone: P2;
  moved: P2;
}

export function goal(scene: SceneName, w: Wishes): Goal {
  const on = scene !== "lost" || w.on;
  let phone = START;
  if (scene === "look") {
    const [angle, far] = w.orbit;
    phone = [Math.sin(angle) * far, Math.cos(angle) * far];
  } else if (scene === "walk") {
    phone = [START[0] + w.walked * WALK, START[1]];
  }
  return {
    on,
    sheet: on ? [0, 0] : w.sheet,
    phone,
    moved: scene === "move" ? w.moved : [0, 0],
  };
}

/** A way on the screen in metres, and how the ground lies under it. */
export interface Pull {
  /** Pixels. */
  dx: number;
  dy: number;
  /** Pixels per metre. */
  scale: number;
  az: number;
  el: number;
}

/** The way on the ground that looks like this way on the screen. */
export function onGround({ dx, dy, scale, az, el }: Pull): P2 {
  const a = dx / scale;
  const b = dy / (scale * Math.sin(el));
  const [c, n] = [Math.cos(az), Math.sin(az)];
  return [a * c - b * n, a * n + b * c];
}

/** What a pull of the handle makes of the wishes it started from. */
export function pull(scene: SceneName, from: Wishes, by: Pull): Wishes {
  const [gx, gy] = onGround(by);
  if (scene === "lost") {
    return {
      ...from,
      on: false,
      sheet: [
        clamp(from.sheet[0] + by.dx / by.scale, -1.4, 4.6),
        clamp(from.sheet[1] - by.dy / by.scale, -3.4, 1.2),
      ],
    };
  }
  if (scene === "look") {
    const [angle, far] = from.orbit;
    const x = Math.sin(angle) * far + gx;
    const y = Math.max(0.2, Math.cos(angle) * far + gy);
    return {
      ...from,
      orbit: [
        clamp(Math.atan2(x, y), -0.95, 0.95),
        clamp(Math.hypot(x, y), 1.9, 3.7),
      ],
    };
  }
  if (scene === "walk") {
    // Only the part of the pull along the path counts.
    const ux = Math.cos(by.az);
    const uy = -Math.sin(by.az) * Math.sin(by.el);
    const along = (by.dx * ux + by.dy * uy) / (by.scale * (ux * ux + uy * uy));
    return { ...from, walked: clamp(from.walked + along / WALK, 0, 1) };
  }
  if (scene === "move") {
    return {
      ...from,
      moved: [
        clamp(from.moved[0] + gx, -1.3, 1.6),
        clamp(from.moved[1] + gy, -1.4, 0.9),
      ],
    };
  }
  return from;
}

/** Puts the code up, or takes it off to where it hung. */
export const hang = (w: Wishes, on: boolean): Wishes => ({
  ...w,
  on,
  sheet: on ? [0, 0] : HOME,
});

/** What happens when the handle is let go: things near their place snap to it. */
export function letGo(scene: SceneName, w: Wishes): Wishes {
  if (scene === "lost") {
    return hang(w, Math.hypot(...w.sheet) < 1.15);
  }
  if (scene === "move" && Math.hypot(...w.moved) < 0.18) {
    return { ...w, moved: [0, 0] };
  }
  return w;
}
