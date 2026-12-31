/**
 * A walk on one figure: the feet are where the ground is, the hips go down
 * until the legs reach them, and all the rest follows. Steps have a depth: what
 * comes nearer to the viewer goes down and gets larger.
 *
 * Sidecar: `figure-walk.ts.md`.
 */

import { MathUtils } from "three";
import { smoothstep } from "../smoothstep";
import {
  drift,
  footfallAt,
  gaitAt,
  OWN,
  stridesAt,
  WALK_STYLE,
  type Footfall,
  type WalkStyle,
} from "./figure-gait";
import { BONE, BONES, MOST_BONES, type FigureSkin } from "./figure-skin";
import { SIDES, type LimbName, type Side, type Spot } from "./skeleton";

/** How a foot is painted in the drawing of a step. */
export interface PaintedFoot {
  /** How high its ankle is when it stands flat, part of the height. */
  readonly ankle: number;
  /** How far it is tipped: the toes up is more than 0. */
  readonly tip: number;
}
export type StepFeet = Readonly<Record<Side, PaintedFoot>>;

export interface WalkAsk {
  readonly seed: number;
  readonly second: number;
  /** How many times both legs have stepped; by the second unless given. */
  readonly strides?: number;
  /** Half a step, part of the height; what the figure bears unless given. */
  readonly step?: number;
  /** Whether it is seen from behind; by the heading unless given. */
  readonly isAway?: boolean;
  /** 0 at the viewer, and on to the picture's right. */
  readonly heading: number;
  readonly strength: number;
  /** So much of what the legs, and of what all above them does is followed. */
  readonly legs: number;
  readonly upper: number;
  /** Of a turned body's narrowing, as `Moment` has it. */
  readonly narrow: number;
  /** Of its own movement each limb takes so much. */
  readonly swings: Readonly<Record<LimbName, number>>;
  /** The mesh is that of a drawing in the middle of a step, seen from the
   *  side; missing for one from the front. */
  readonly feet?: StepFeet;
  readonly style?: WalkStyle;
}

type Vec = readonly [x: number, y: number, z: number];
interface LegPose {
  readonly name: "legR" | "legL";
  readonly foot: Footfall;
  readonly hip: Vec;
  readonly knee: Vec;
  readonly ankle: Vec;
  readonly tip: number;
}
interface Borne {
  readonly strength: number;
  readonly share: number;
}
/** All of a walk at one moment, for one figure. */
export interface WalkPose {
  readonly ask: WalkAsk;
  readonly borne: { readonly upper: Borne; readonly legs: Borne };
  /** Seen from behind the picture is the other way round. */
  readonly mirror: 1 | -1;
  /** To where it walks: in its picture, and to the viewer. */
  readonly way: readonly [side: number, near: number];
  /** Half a step, part of the height. */
  readonly step: number;
  readonly sway: number;
  readonly drop: number;
  readonly roll: number;
  readonly yaw: number;
  readonly lean: number;
  readonly nod: number;
  readonly headTip: number;
  /** How far each arm is swung, radians. */
  readonly arms: Readonly<Record<Side, number>>;
  readonly legs: readonly [LegPose, LegPose];
}

const { clamp, lerp } = MathUtils;
const TAU = 2 * Math.PI;
/** Seen a little from above; what is nearer is larger. */
const VIEW = { down: 0.42, near: 0.9, aside: 0.25 } as const;
/** Half a step, times the leg, and the most of the drawing of a step: more
 *  makes short legs sink. */
const STEP = { ofLeg: 0.52, most: 0.15, least: 0.07, ofDrawing: 0.15 } as const;
/** From these strengths on a longer step, and all else, stays as it is. */
const MOST = { step: 1.5, all: 1.35, arms: 1.1 } as const;
/** A picture from the front goes so much of its way aside: legs that swing in
 *  its plane open and close like scissors. */
const FRONT_ASIDE = 0.35;
/** Further round than this it shows its back. */
const AWAY = Math.cos(MathUtils.degToRad(100));
/** In the drawing of a step the legs are apart and the hips low: so much higher
 *  they go over a leg that stands. */
const VAULT = 0.035;
/** A leg is never quite straight. */
const STRETCHED = 0.995;

const toView = ([x, y, z]: Vec): Vec => [
  x * (1 + z * VIEW.near * VIEW.aside),
  y - z * VIEW.down,
  1 + z * VIEW.near,
];
const apart = (a: Spot, b: Spot): number =>
  Math.hypot(b[0] - a[0], b[1] - a[1]);

const legOf = (
  { joints }: Pick<FigureSkin, "joints">,
  name: "legR" | "legL",
) => {
  const [hip, knee, foot] = joints[name] as readonly [Spot, Spot, Spot];
  return { hip, knee, foot, upper: apart(hip, knee), lower: apart(knee, foot) };
};

/** Half a step of a figure, part of its height. */
function halfStep(
  skin: Pick<FigureSkin, "joints">,
  strength: number,
  isStepDrawing: boolean,
): number {
  const long = (["legR", "legL"] as const).reduce((sum, name) => {
    const { upper, lower } = legOf(skin, name);
    return sum + (upper + lower) / 2;
  }, 0);
  const own = clamp(STEP.ofLeg * long, STEP.least, STEP.most);
  const now = own * Math.min(strength, MOST.step);
  return isStepDrawing ? Math.min(now, STEP.ofDrawing) : now;
}

/** Below this strength a walk is hardly one. */
const CALMEST = 0.2;
/** What of the strength of a walk is borne when `share` of it is followed: it is
 *  calmer first, and only a figure that does not bear the calmest one either
 *  goes back to how it was drawn. */
function borneOf(strength: number, share: number): Borne {
  const all = strength * share;
  const own = Math.max(Math.min(CALMEST, strength), all);
  return { strength: own, share: own > 0 ? all / own : 0 };
}

/** What the body is at one moment of a walk. */
export function walkPose(skin: FigureSkin, ask: WalkAsk): WalkPose {
  const { seed, heading, feet, swings, style = WALK_STYLE } = ask;
  const t = ask.strides ?? stridesAt(seed, ask.second, style);
  const gait = gaitAt(seed, t, style);
  const { uneven } = style;
  const borne = {
    upper: borneOf(ask.strength, ask.upper),
    legs: borneOf(ask.strength, ask.legs),
  };
  const { strength, share } = borne.legs;
  const up = Math.min(MOST.all, borne.upper.strength) * borne.upper.share;
  const low = Math.min(MOST.all, strength) * share;
  const calm = Math.min(1, borne.upper.strength) * borne.upper.share;
  const chances = uneven * calm;
  const isAway = ask.isAway ?? Math.cos(heading) < AWAY;
  const mirror = isAway ? -1 : 1;
  const side = mirror * Math.sin(heading);
  const near = Math.cos(heading);
  const fx = feet ? side : side * FRONT_ASIDE;
  const fz = feet ? near : Math.sqrt(1 - fx * fx) * (mirror < 0 ? -1 : 1);
  const step = ask.step ?? halfStep(skin, strength, feet !== undefined) * share;
  /** 1: over the right leg. */
  const beat = Math.cos(TAU * (t - 0.3));
  const wander = (own: number, pace: number): number =>
    chances * drift(seed + own, t * pace);

  const sway = -gait.sway * low * beat;
  const roll = gait.roll * up * beat;
  const yaw =
    gait.twist * up * Math.sin(TAU * (t + 0.18)) + 0.05 * wander(OWN.yaw, 0.35);
  // Forward is a tip to the right in the drawing of a step, and a nod in the
  // one from the front.
  const forward = 0.025 * wander(OWN.lean, 0.4);
  const lean = feet ? forward : 0;
  const nod = gait.nod * up * 0.6 + (feet ? 0 : forward);
  const headTip =
    0.05 * wander(OWN.tilt, 0.45) + 0.025 * wander(OWN.shake, 1.1);

  const { hips } = skin;
  const goal = SIDES.map((name, i) => {
    const leg = legOf(skin, `leg${name}`);
    const foot = footfallAt(seed, t, i as 0 | 1, style);
    const k = swings[`leg${name}`];
    const u = step * k * (foot.ahead + foot.spot);
    const wide = foot.wide * share * k * Math.min(1, strength);
    // Aside of each other they come nearer to the middle line: too near, and
    // the flat legs would tangle.
    const close = lerp(
      1,
      lerp(foot.together, 1, fx),
      Math.min(1, share * k * strength * 1.2),
    );
    const own = feet?.[name];
    const x = own
      ? lerp(leg.foot[0], lerp(hips[0], leg.hip[0], 0.5), share)
      : hips[0] + (leg.foot[0] - hips[0]) * close;
    const high = own ? lerp(leg.foot[1], own.ankle, share) : leg.foot[1];
    const ankle: Vec = [
      x + fx * u + fz * wide,
      high + gait.lift * low * k * foot.up,
      fz * u - fx * wide,
    ];
    const tip = foot.tip * Math.min(1, strength) * share * k;
    return { name: `leg${name}` as const, leg, foot, ankle, tip };
  });

  const hipAt = ([px, py]: Spot, drop: number): Vec => {
    const [x, y, a] = [px - hips[0], py - hips[1], -yaw * 0.45];
    return [
      hips[0] + sway + x * Math.cos(a) - y * roll,
      hips[1] - drop + y + x * roll,
      x * Math.sin(a),
    ];
  };
  /** 1: the feet are furthest apart, -1: one passes the other. */
  const bob = Math.cos(2 * TAU * (t - 0.05));
  // The hips go down until both legs reach.
  let drop =
    gait.squat * low +
    0.006 * uneven * share * (1 + drift(seed + OWN.squat, t * 0.8)) +
    0.007 * low * bob -
    (feet ? VAULT * low * (1 - bob) * 0.5 : 0);
  for (const { leg, ankle } of goal) {
    const reach = (leg.upper + leg.lower) * STRETCHED;
    for (let n = 0; n < 3; n++) {
      const hip = hipAt(leg.hip, drop);
      const flat = Math.hypot(hip[0] - ankle[0], hip[2] - ankle[2]);
      const most = Math.sqrt(Math.max(0, reach * reach - flat * flat));
      drop += Math.max(0, hip[1] - ankle[1] - most);
    }
  }
  const legs = goal.map(({ name, leg, foot, ankle, tip }): LegPose => {
    const hip = hipAt(leg.hip, drop);
    return { name, foot, hip, ankle, tip, knee: kneeOf(leg, hip, ankle) };
  });
  function kneeOf(
    { hip: h, knee: k, foot: f, upper, lower }: ReturnType<typeof legOf>,
    hip: Vec,
    ankle: Vec,
  ): Vec {
    const way = [0, 1, 2].map((j) => ankle[j]! - hip[j]!);
    const far = Math.hypot(...way) || 1;
    const e = way.map((v) => v / far) as unknown as Vec;
    const long = clamp(
      far,
      Math.abs(upper - lower) + 1e-4,
      upper + lower - 1e-4,
    );
    const along = (upper ** 2 - lower ** 2 + long * long) / (2 * long);
    const bend = Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
    // How far the knee stands out as it was painted. All more than that goes to
    // where it walks.
    const [rx, ry] = [f[0] - h[0], f[1] - h[1]];
    const out =
      ((k[1] - h[1]) * rx - (k[0] - h[0]) * ry) / (Math.hypot(rx, ry) || 1);
    const painted = feet
      ? 0
      : clamp(out, -bend, bend) * (1 - 0.5 * Math.abs(fx));
    const front = Math.sqrt(Math.max(0, bend ** 2 - painted ** 2));
    const dot = fx * e[0] + fz * e[2];
    const pole = [fx - dot * e[0], -dot * e[1], fz - dot * e[2]];
    const size = Math.hypot(...pole) || 1;
    const [px, py, pz] = pole.map((v) => v / size) as unknown as Vec;
    // Upright on both, and to the side where the knee was painted: only so the
    // two ways add up to `bend`, and the leg keeps its length.
    const [sx, sy, sz] = [
      py * e[2] - pz * e[1],
      pz * e[0] - px * e[2],
      px * e[1] - py * e[0],
    ];
    const by = sy * e[0] - sx * e[1] < 0 ? -painted : painted;
    return [
      hip[0] + e[0] * along + px * front + sx * by,
      hip[1] + e[1] * along + py * front + sy * by,
      hip[2] + e[2] * along + pz * front + sz * by,
    ];
  }
  const armOf = (name: Side, i: number): number => {
    const own =
      gait.arm *
      Math.min(borne.upper.strength, MOST.arms) *
      borne.upper.share *
      Math.sin(TAU * (t + 0.25 + (i === 0 ? 0.5 : 0)));
    const idle = 0.07 * drift(seed + OWN.armSway + i, t * 0.55);
    return (own + idle * chances) * swings[`arm${name}`];
  };
  return {
    ...{
      ask,
      borne,
      mirror,
      way: [fx, fz],
      step,
      sway,
      drop,
      roll,
      yaw,
      lean,
      nod,
    },
    ...{ headTip, arms: { R: armOf("R", 0), L: armOf("L", 1) } },
    legs: legs as unknown as WalkPose["legs"],
  };
}

type Placer = (x: number, y: number, to: [number, number]) => void;

/** Along a limb that looks shorter than it is, its end keeps nearly its size and
 *  the rest is pressed more: what hangs on that end is not pressed, and would
 *  lie over it. From 0 to 1, `end`: the slope at 1; up to 3 it never goes
 *  back. */
function pressed(t: number, end: number): number {
  if (t <= 0) return t;
  if (t >= 1) return 1 + (t - 1) * end;
  return t - (end - 1) * t * t * (1 - t);
}

/** What hangs between two joints of the picture, laid between their new
 *  places; crosswise it is only as large as it is near. `isFoot`: a foot is at
 *  its end. */
function between(a: Spot, b: Spot, from: Vec, to: Vec, isFoot = false): Placer {
  const long = apart(a, b) || 1e-6;
  const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const [vx, vy] = [to[0] - from[0], to[1] - from[1]];
  // A limb that points at the viewer is short: its own direction holds then.
  const [mx, my] = [vx + ux * long * 0.35, vy + uy * long * 0.35];
  const size = Math.hypot(mx, my) || 1;
  const [nx, ny] = [mx / size, my / size];
  const now = Math.hypot(vx, vy) || 1e-6;
  const end = isFoot ? clamp((long * to[2]) / now, 0.4, 3) : 1;
  return (x, y, out) => {
    const t = ((x - a[0]) * ux + (y - a[1]) * uy) / long;
    const near = lerp(from[2], to[2], clamp(t, 0, 1));
    const d = ((y - a[1]) * ux - (x - a[0]) * uy) * near;
    const along = isFoot ? pressed(t, end) : t;
    out[0] = from[0] + along * vx - ny * d;
    out[1] = from[1] + along * vy + nx * d;
  };
}
/** As it is, at another place, turned and larger. */
function stiff(a: Spot, to: Vec, turn: number, size: number): Placer {
  const [c, s] = [Math.cos(turn) * size, Math.sin(turn) * size];
  return (x, y, out) => {
    const [dx, dy] = [x - a[0], y - a[1]];
    out[0] = to[0] + c * dx - s * dy;
    out[1] = to[1] + s * dx + c * dy;
  };
}
const turnFrom = (a: Spot, b: Spot, from: Vec, to: Vec): number => {
  const by =
    Math.atan2(to[1] - from[1], to[0] - from[0]) -
    Math.atan2(b[1] - a[1], b[0] - a[0]);
  return Math.atan2(Math.sin(by), Math.cos(by));
};

/** Of a foot, all that is lower than `from` goes with the foot, and what is
 *  higher than `to` with the shin. */
const FOOT = { from: 0.045, over: 0.075 } as const;
/** How a turned body slides within its outline and gets narrower, and how far
 *  its head goes to where it looks. */
const TURN = {
  much: 0.75,
  ...{ slide: { body: 0.2, head: 0.12 }, squash: { body: 0.24, head: 0.08 } },
  reach: 0.02,
  /** Of one whose head somebody moves: as it stands, or it would jump when it
   *  begins to walk. */
  acted: { much: 1, skew: 0.035 },
} as const;

/** What somebody's own head does to a figure that walks, as `Moment` has it;
 *  it takes the place of what the walk does to the head. */
export interface ActedWalk {
  readonly turn: number;
  readonly headTurn: number;
  readonly nod: number;
  readonly tilt: number;
  readonly lean: number;
  readonly rise: number;
  readonly hop: number;
  /** How much higher the head is, and how much taller. */
  readonly up: number;
  readonly tall: number;
}

/** Puts the place of each point of `skin` in a walk into `out`, as
 *  `bendFigure` does. */
export function bendWalk(
  skin: FigureSkin,
  pose: WalkPose,
  out: Float32Array,
  acted?: ActedWalk | false,
): void {
  const { hips, neck, joints } = skin;
  const { ask, borne, mirror, sway, drop, roll, yaw, lean, nod } = pose;
  const [fx, fz] = pose.way;
  const { feet } = ask;
  const bones: Placer[] = new Array<Placer>(BONES);
  const leant = acted ? mirror * acted.lean : 0;

  const chestAt = ([px, py]: Spot): Vec => {
    const [x, y, r] = [px - hips[0], py - hips[1], -roll * 0.6 - lean + leant];
    return [
      hips[0] +
        sway * (1 - 0.5 * clamp(y / 0.35, 0, 1)) +
        x * Math.cos(yaw) -
        y * r,
      hips[1] - drop + y + x * r,
      x * Math.sin(yaw) + y * nod,
    ];
  };
  const turnOfHips = -yaw * 0.45;
  bones[BONE.hips] = (px, py, to) => {
    const [x, y] = [px - hips[0], py - hips[1]];
    const [a, b] = toView([
      hips[0] + sway + x * Math.cos(turnOfHips) - y * roll,
      hips[1] - drop + y + x * roll,
      x * Math.sin(turnOfHips),
    ]);
    to[0] = a;
    to[1] = b;
  };
  bones[BONE.chest] = (x, y, to) => {
    const [a, b] = toView(chestAt([x, y]));
    to[0] = a;
    to[1] = b;
  };
  // Across the line of sight a nod is a tilt.
  const headTurned = acted
    ? leant + mirror * (acted.tilt + acted.nod * Math.sin(acted.headTurn))
    : -roll * 0.25 - lean * 0.5 + pose.headTip;
  bones[BONE.head] = stiff(
    ...([neck, toView(chestAt(neck))] as const),
    ...([headTurned, 1] as const),
  );
  for (const { name, hip, knee, ankle, tip } of pose.legs) {
    const [h, k, f] = joints[name] as readonly [Spot, Spot, Spot];
    const [a, b, c] = [toView(hip), toView(knee), toView(ankle)];
    const own = feet?.[name === "legR" ? "R" : "L"];
    const painted = own?.tip ?? 0;
    bones[BONE[name]] = between(h, k, a, b);
    const shin = between(k, f, b, c, true);
    const turn = tip * fx - painted * borne.legs.share;
    // From the front a foot that is tipped is seen taller or flatter.
    const tall = 1 + tip * fz * (tip < 0 ? -0.55 : 0.5);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const [pc, ps] = [Math.cos(painted), Math.sin(painted)];
    bones[BONE[name] + 1] = (x, y, to) => {
      const [dx, dy] = [x - f[0], y - f[1]];
      const over = dy * pc - dx * ps;
      const share = smoothstep(0, 1, (FOOT.from - over) / FOOT.over);
      shin(x, y, to);
      if (share === 0) return;
      const [px, py] = [dx * c[2], dy * c[2] * tall];
      to[0] = lerp(to[0], c[0] + cos * px - sin * py, share);
      to[1] = lerp(to[1], c[1] + sin * px + cos * py, share);
    };
  }

  const big = Math.min(1, borne.upper.strength) * borne.upper.share;
  const hands = SIDES.map((side) => {
    const name = `arm${side}` as const;
    const [s, e, h] = joints[name] as readonly [Spot, Spot, Spot];
    const shoulder = chestAt(s);
    const by = pose.arms[side];
    const goes = (p: Spot, turn: number): Vec => {
      const [x, y] = [p[0] - s[0], p[1] - s[1]];
      if (feet) {
        // Painted from the side, an arm turns in the plane of the picture.
        const [c, q] = [Math.cos(turn * 0.8), Math.sin(turn * 0.8)];
        return [
          shoulder[0] + c * x - q * y,
          shoulder[1] + q * x + c * y,
          shoulder[2],
        ];
      }
      const u = -y * Math.sin(turn);
      return [
        shoulder[0] + x * (1 - 0.12 * big * ask.swings[name]) + fx * u,
        shoulder[1] +
          y * Math.cos(turn) -
          Math.abs(x) * 0.05 * big * ask.swings[name],
        shoulder[2] + fz * u,
      ];
    };
    const [a, b, c] = [
      toView(shoulder),
      toView(goes(e, by)),
      toView(goes(h, by * 1.25)),
    ];
    const turn = turnFrom(e, h, b, c);
    const size = Math.hypot(c[0] - b[0], c[1] - b[1]) / (apart(e, h) || 1);
    bones[BONE[name]] = between(s, e, a, b);
    bones[BONE[name] + 1] = stiff(e, b, turn, size);
    return { side, hand: h, at: c, turn };
  });

  const { count, x, y, bones: which, shares, head, room } = skin;
  const much = acted ? TURN.acted.much : TURN.much;
  const side = feet ? 0 : mirror * Math.sin(ask.heading) * much;
  // In the drawing of a step the body is painted from the side: there only
  // the way from it to where the head looks slides.
  const headSide = acted
    ? mirror * Math.sin(acted.headTurn - (feet ? acted.turn : 0)) * much
    : side;
  const sideAt = (h: number): number => side + (headSide - side) * h;
  const { slide, squash } = TURN;
  const narrowAt = (h: number): number =>
    1 - lerp(squash.body, squash.head, h) * Math.abs(sideAt(h)) * ask.narrow;
  const slideAt = (h: number): number =>
    lerp(slide.body * ask.narrow, slide.head, h) * sideAt(h);
  const grips = skin.held.map((one) => {
    const { hand, at, turn } = hands.find(({ side: s }) => s === one.side)!;
    const to: Vec = [(at[0] + slideAt(0) * one.room) * narrowAt(0), at[1], 1];
    return { share: one.share, place: stiff(hand, to, turn, 1) };
  });
  const to: [number, number] = [0, 0];
  for (let i = 0; i < count; i++) {
    const h = head[i]!;
    const px = x[i]! + slideAt(h) * room[i]!;
    let py = y[i]!;
    if (acted) py += h * (acted.up + acted.tall * Math.max(0, py - neck[1]));
    let bx = 0;
    let by = 0;
    for (let k = i * MOST_BONES; k < (i + 1) * MOST_BONES; k++) {
      const share = shares[k]!;
      if (share === 0) continue;
      bones[which[k]!]!(px, py, to);
      bx += share * to[0];
      by += share * to[1];
    }
    bx = bx * narrowAt(h) + TURN.reach * sideAt(h) * h;
    for (const { share, place } of grips) {
      const k = share[i]!;
      if (k === 0) continue;
      const [softX, softY] = [bx, by];
      place(x[i]!, y[i]!, to);
      bx += k * (to[0] - softX);
      by += k * (to[1] - softY);
    }
    if (acted) {
      bx += TURN.acted.skew * side * by;
      by = by * (1 + acted.rise) + acted.hop;
    }
    out[2 * i] = mirror * bx;
    out[2 * i + 1] = by;
  }
}
