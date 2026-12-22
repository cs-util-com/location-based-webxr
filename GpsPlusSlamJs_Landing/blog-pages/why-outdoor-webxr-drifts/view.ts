// Where the phone is on the page and what it is pointed at: plain geometry,
// without the page itself.

import {
  CODE,
  DOTS,
  PIN,
  PLINTH_HEIGHT,
  wrapAngle,
  type Vec2,
  type Vec3,
} from "./places";

const EYE_HEIGHT = 1.56;
const RED: Vec3 = [0.72, 0.022, 0.012];
const BLUE: Vec3 = [0.01, 0.1, 0.82];

/** Everything that moves is a number in here. */
export type Pose = {
  /** Where the reader stands around the plinth, and how far from it. */
  az: number;
  rho: number;
  /** How far the phone is turned away from the plinth. */
  aim: number;
  /** The jump of everything virtual. */
  slipX: number;
  slipY: number;
  /** The wrong place of the sculpture alone. */
  fitX: number;
  fitY: number;
  fitR: number;
  /** The sculpture's size, 0 to 1. */
  size: number;
  /** How far the red and the blue lines are drawn. */
  red: number;
  blue: number;
  /** The smear and the tilt of a jolt, and the bobbing of a walk. */
  blur: number;
  turn: number;
  bob: number;
  /** How far the brackets have closed around the code. */
  scan: number;
};

export interface Stage {
  w: number;
  h: number;
  /** The text runs down the left of the stage instead of below it. */
  wide: boolean;
  /** Width of the text, which a wide stage keeps free. */
  text: number;
}

/** The phone at rest: pixels of the stage. */
interface Layout {
  /** The phone's width, upper edge and corner radius. */
  pw: number;
  top: number;
  r: number;
  /** What the phone is pointed at. */
  cx: number;
  cy: number;
  /** Focal length. */
  f: number;
  /** How far the phone can move sideways. */
  room: number;
}

export interface View extends Layout {
  eye: Vec3;
  yaw: number;
  /** The direction from the eye to the plinth. */
  home: number;
  /** How far the phone has moved sideways. */
  x: number;
}

/** A line from where a thing belongs to where it stands. */
export interface Mark {
  from: Vec2;
  to: Vec2;
  z: number;
  color: Vec3;
  size: number;
  /** Size of a ring at its start; 0 draws a dot. */
  ring: number;
}

function layout({ w, h, wide, text }: Stage): Layout {
  if (wide) {
    const left = text + 40;
    const pw = Math.min((w - left) * 0.62, Math.max(280, h * 0.5));
    const top = h * 0.085;
    return {
      pw,
      top,
      cx: left + (w - left) / 2,
      cy: top + (h - top) * 0.42,
      r: 58,
      f: pw * 1.18,
      room: Math.min(130, (w - left - pw) / 2 - 24),
    };
  }
  const pw = Math.min(w - 92, h * 0.78);
  return {
    pw,
    top: 56,
    cx: w / 2,
    cy: 56 + (h - 56) * 0.4,
    r: 40,
    f: pw * 1.2,
    room: Math.min(70, (w - pw) / 2 - 12),
  };
}

export function lookFrom(stage: Stage, pose: Pose): View {
  const g = layout(stage);
  const az = pose.az + pose.aim * 0.16;
  const eye: Vec3 = [
    Math.cos(az) * pose.rho,
    Math.sin(az) * pose.rho,
    EYE_HEIGHT + pose.bob * 0.022,
  ];
  const home = Math.atan2(-eye[1], -eye[0]);
  // The phone moves with the finger and the square turns under it.
  const x = g.room * Math.tanh(pose.aim / 0.55);
  const yaw = home - pose.aim + Math.atan(x / g.f);
  return { ...g, eye, home, x, yaw };
}

/**
 * @returns the point's place on the stage and the pixels of one metre there,
 *   or null for a point beside or behind the reader
 */
export function project(
  v: View,
  [x, y, z]: Vec3,
): { x: number; y: number; scale: number } | null {
  const dx = x - v.eye[0];
  const dy = y - v.eye[1];
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  const depth = dx * c + dy * s;
  if (depth < 0.2) {
    return null;
  }
  const scale = v.f / depth;
  return {
    x: v.cx + (dx * s - dy * c) * scale,
    y: v.cy - (z - v.eye[2]) * scale,
    scale,
  };
}

/** Is the sculpture, or the place it will move to, on the phone's screen? */
export function isSculptureInView(v: View, pose: Pose): boolean {
  const places: Vec2[] = [
    [pose.fitX, pose.fitY],
    [0, 0],
  ];
  return places.some(([x, y]) => {
    const p = project(v, [x, y, 1.4]);
    return p !== null && Math.abs(p.x - v.cx - v.x) < v.pw / 2 + 0.72 * p.scale;
  });
}

/** How far the phone must be turned to look at the printed code. */
export const aimAtCode = (v: View): number =>
  wrapAngle(v.home - Math.atan2(CODE[1] - v.eye[1], CODE[0] - v.eye[0]));

export function marksOf(pose: Pose): Mark[] {
  const marks: Mark[] = [];
  const top = PLINTH_HEIGHT + 0.012;
  const add = (from: Vec2, by: Vec2, mark: Omit<Mark, "from" | "to">) =>
    marks.push({ from, to: [from[0] + by[0], from[1] + by[1]], ...mark });
  if (pose.red > 0.02) {
    const by: Vec2 = [pose.slipX, pose.slipY];
    for (const place of [PIN, ...DOTS]) {
      add(place, by, { z: 0.012, color: RED, size: pose.red, ring: 0 });
    }
    add([0, 0], by, { z: top, color: RED, size: pose.red * 1.25, ring: 0 });
  }
  if (pose.blue > 0.02) {
    const ring = 0.2 + pose.blue * 0.8;
    const by: Vec2 = [pose.fitX, pose.fitY];
    add([0, 0], by, { z: top, color: BLUE, size: pose.blue * 1.5, ring });
  }
  return marks;
}
