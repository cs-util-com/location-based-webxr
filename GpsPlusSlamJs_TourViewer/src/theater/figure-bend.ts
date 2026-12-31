/**
 * Where every point of a figure's mesh is at one moment. The face and the
 * clothes slide within their outline as the theater shows a turn and a nod,
 * the bones turn what hangs on them, and the lowest of it stands on the
 * ground.
 *
 * Sidecar: `figure-bend.ts.md`.
 */

import { MathUtils } from "three";
import { BONE, BONES, MOST_BONES, type FigureSkin } from "./figure-skin";
import { bendWalk, type WalkPose } from "./figure-walk";
import { LIMBS, type LimbName, type Spot } from "./skeleton";

/** One limb against how it was drawn, radians, counter-clockwise as the
 *  picture is seen. */
export interface LimbTurn {
  readonly upper: number;
  /** On top of that of the upper part. */
  readonly lower: number;
}

/** Radians, and parts of the picture's height. */
export interface Moment {
  /** Where the body and the head look: 0 at the viewer, and on to the
   *  picture's right. */
  readonly turn: number;
  readonly headTurn: number;
  /** Of how a turned body gets narrower and its clothes slide, so much is
   *  shown, 0 to 1: stiff things beside each other have no room for all. */
  readonly narrow: number;
  /** Up is more than 0. */
  readonly nod: number;
  /** The head about the neck, and the body about the hips. */
  readonly tilt: number;
  readonly lean: number;
  readonly limbs: Readonly<Record<LimbName, LimbTurn>>;
  /** How far a foot is taken up. */
  readonly lift: Readonly<Record<"legR" | "legL", number>>;
  /** How far the whole figure is above the ground. */
  readonly hop: number;
  /** How much taller the head and the whole of it are, as when it speaks. */
  readonly stretch: number;
  readonly rise: number;
  /** How much higher the head is carried. */
  readonly headUp: number;
  /** All of a walk; then of the others only `turn` and `headTurn` count, unless
   *  it `isActed`. */
  readonly walk?: WalkPose;
  /** Somebody's own head moves it: it counts during a walk as well, in place of
   *  what a walk does to a head. */
  readonly isActed?: true;
  /** Whether it shows its back, for one who remembers what was seen before. */
  readonly isAway?: boolean;
}

const HANGS: LimbTurn = Object.freeze({ upper: 0, lower: 0 });
/** As it was drawn. */
export const AT_REST: Moment = Object.freeze({
  ...{ turn: 0, headTurn: 0, narrow: 1, nod: 0, tilt: 0, lean: 0 },
  limbs: Object.freeze({ armR: HANGS, armL: HANGS, legR: HANGS, legL: HANGS }),
  lift: Object.freeze({ legR: 0, legL: 0 }),
  ...{ hop: 0, stretch: 0, rise: 0, headUp: 0 },
});

/** The body as `figure-warp.ts` has it; a test holds it to that. The head is
 *  far stiffer than there. On this mesh it has no neck of its own to bend, so
 *  what slides within it pulls at a hat, a brim and a beard. It goes aside and
 *  down as one piece instead. */
const LOOK = {
  squash: { body: 0.24, head: 0.08 },
  skew: 0.035,
  slide: { body: 0.2, head: 0.12 },
  /** How far a head goes to where it looks, part of the height. */
  reach: 0.02,
} as const;
/** Of the head's height: so much lower it is with a nod of one radian, and so
 *  much less tall. */
const NOD = { down: 0.25, squash: 0.12 } as const;
/** Further round than this it shows its back. */
const AWAY = Math.cos(MathUtils.degToRad(100));

export const isAwayAt = ({
  headTurn,
  isAway = Math.cos(headTurn) < AWAY,
}: Pick<Moment, "headTurn" | "isAway">): boolean => isAway;

/** How much higher a head of `headH` is with its nod, and how much taller. */
function noddedHead(
  { nod, headTurn, stretch, headUp }: Moment,
  headH: number,
): { readonly up: number; readonly tall: number } {
  const nods = nod * Math.cos(headTurn);
  return {
    up: NOD.down * nods * headH + headUp,
    tall: (1 - NOD.squash * Math.abs(nods)) * (1 + stretch) - 1,
  };
}

/** Six numbers for each bone: a turn and a way. */
const bonesNow = new Float32Array(BONES * 6);

/** `turn` about `pivot`, on top of what the bone `on` does. */
function setBone(bone: number, on: number, pivot: Spot, turn: number): void {
  const m = bonesNow;
  const [a, b, c, d, e, f] = m.subarray(on * 6, on * 6 + 6) as unknown as [
    ...[number, number, number, number, number, number],
  ];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [px, py] = pivot;
  const [ex, ey] = [px - cos * px + sin * py, py - sin * px - cos * py];
  m[bone * 6] = a * cos + c * sin;
  m[bone * 6 + 1] = b * cos + d * sin;
  m[bone * 6 + 2] = c * cos - a * sin;
  m[bone * 6 + 3] = d * cos - b * sin;
  m[bone * 6 + 4] = a * ex + c * ey + e;
  m[bone * 6 + 5] = b * ex + d * ey + f;
}

/** The one stiff movement of what a hand holds: where the hand goes, and the
 *  turn of the lower arm. Nothing of it is squashed or slides. */
function gripOf(
  { joints }: FigureSkin,
  { side, room }: FigureSkin["held"][number],
  m: Moment,
  mirror: number,
): readonly number[] {
  const hand = joints[`arm${side}`][2]!;
  const o = (BONE[`arm${side}`] + 1) * 6;
  const [a, b, c, d, e, f] = bonesNow.subarray(o, o + 6) as unknown as [
    ...[number, number, number, number, number, number],
  ];
  const bodySide = Math.sin(m.turn);
  const px = hand[0] + mirror * LOOK.slide.body * m.narrow * bodySide * room;
  const [bx, by] = [a * px + c * hand[1] + e, b * px + d * hand[1] + f];
  const narrow = 1 - LOOK.squash.body * m.narrow * Math.abs(bodySide);
  const toX = mirror * bx * narrow + LOOK.skew * bodySide * by;
  const toY = by * (1 + m.rise);
  return [
    ...[mirror * a, b, mirror * c, d],
    toX - mirror * (a * hand[0] + c * hand[1]),
    toY - (b * hand[0] + d * hand[1]),
  ];
}

/** A point in the middle of a longer side stays on it, or the mesh opens
 *  there. */
function tie({ ties }: FigureSkin, out: Float32Array): void {
  for (let t = 0; t < ties.length; t += 3) {
    const [middle, a, b] = [ties[t]!, ties[t + 1]!, ties[t + 2]!];
    out[2 * middle] = (out[2 * a]! + out[2 * b]!) / 2;
    out[2 * middle + 1] = (out[2 * a + 1]! + out[2 * b + 1]!) / 2;
  }
}

/**
 * Puts the place of each point of `skin` at the moment `m` into `out`, x and y
 * of one after the other: parts of the height, y from the ground. Says how far
 * it had to be taken down or up to stand.
 */
export function bendFigure(
  skin: FigureSkin,
  m: Moment,
  out: Float32Array,
): number {
  if (m.walk !== undefined) {
    // Its feet are where the ground is, some nearer and some farther.
    bendWalk(
      skin,
      m.walk,
      out,
      m.isActed && { ...m, ...noddedHead(m, skin.headH) },
    );
    tie(skin, out);
    return 0;
  }
  const { count, x, y, bones, shares, head, room, down } = skin;
  const { neck, hips, headH, joints } = skin;
  const { nod } = m;
  // Seen from behind the picture is the other way round.
  const mirror = isAwayAt(m) ? -1 : 1;
  const headSide = Math.sin(m.headTurn);
  const bodySide = Math.sin(m.turn);
  const slide = LOOK.slide.body * m.narrow;
  const squash = LOOK.squash.body * m.narrow;
  const { up, tall: headTall } = noddedHead(m, headH);

  bonesNow.set([1, 0, 0, 1, 0, 0]);
  setBone(BONE.chest, BONE.hips, hips, mirror * m.lean);
  // Across the line of sight a nod is a tilt.
  setBone(BONE.head, BONE.chest, neck, mirror * (m.tilt + nod * headSide));
  for (const limb of LIMBS) {
    const on = limb.startsWith("arm") ? BONE.chest : BONE.hips;
    const [root, middle] = joints[limb] as readonly [Spot, Spot];
    const { upper, lower } = m.limbs[limb];
    setBone(BONE[limb], on, root, mirror * upper);
    setBone(BONE[limb] + 1, BONE[limb], middle, mirror * lower);
  }

  const grips = skin.held.map((one) => ({
    share: one.share,
    g: gripOf(skin, one, m, mirror),
  }));
  const { legR, legL } = down;
  for (let i = 0; i < count; i++) {
    const h = head[i]!;
    const side = bodySide + (headSide - bodySide) * h;
    const px =
      x[i]! +
      mirror * (slide + (LOOK.slide.head - slide) * h) * side * room[i]!;
    let py = y[i]! + legR[i]! * m.lift.legR + legL[i]! * m.lift.legL;
    py += h * (up + headTall * Math.max(0, py - neck[1]));
    let bx = 0;
    let by = 0;
    for (let k = i * MOST_BONES; k < (i + 1) * MOST_BONES; k++) {
      const share = shares[k]!;
      if (share === 0) continue;
      const o = bones[k]! * 6;
      bx +=
        share * (bonesNow[o]! * px + bonesNow[o + 2]! * py + bonesNow[o + 4]!);
      by +=
        share *
        (bonesNow[o + 1]! * px + bonesNow[o + 3]! * py + bonesNow[o + 5]!);
    }
    const narrow =
      1 - (squash + (LOOK.squash.head - squash) * h) * Math.abs(side);
    const softX =
      mirror * bx * narrow +
      LOOK.skew * bodySide * by +
      LOOK.reach * headSide * h;
    const softY = by * (1 + m.rise);
    out[2 * i] = softX;
    out[2 * i + 1] = softY;
    // The shares of two things are no more than 1 together.
    for (const { share, g } of grips) {
      const k = share[i]!;
      if (k === 0) continue;
      const [ox, oy] = [x[i]!, y[i]!];
      out[2 * i]! += k * (g[0]! * ox + g[2]! * oy + g[4]! - softX);
      out[2 * i + 1]! += k * (g[1]! * ox + g[3]! * oy + g[5]! - softY);
    }
  }
  tie(skin, out);

  let lowest = Infinity;
  for (const { corners, parts } of skin.soles) {
    const at =
      out[2 * corners[0] + 1]! * parts[0] +
      out[2 * corners[1] + 1]! * parts[1] +
      out[2 * corners[2] + 1]! * parts[2];
    lowest = Math.min(lowest, at);
  }
  const by = m.hop - (Number.isFinite(lowest) ? lowest : 0);
  for (let i = 0; i < count; i++) out[2 * i + 1]! += by;
  return by;
}

/** What became of the triangles of a mesh. */
interface Stretch {
  /** The longest that a length in one of them became, times its own. */
  readonly most: number;
  /** The shortest. */
  readonly least: number;
}
export interface Strain extends Stretch {
  /** The same of those that lie beside a held thing; they do not count for the
   *  others. */
  readonly beside: Stretch;
  /** One of them lies the other way round. */
  readonly isFolded: boolean;
  /** Of its `seams`, which do not count for the others: the part of the figure
   *  that is folded there, and the longest that a length became. */
  readonly seams: { readonly folded: number; readonly most: number };
}

/** How far the mesh is stretched, pressed and folded at the places `at`. */
export function strainOf(
  {
    index,
    x,
    y,
    beside,
    seams,
    firm = index.length,
  }: Pick<FigureSkin, "index" | "x" | "y"> &
    Partial<Pick<FigureSkin, "beside" | "firm" | "seams">>,
  at: Float32Array,
  isAway = false,
): Strain {
  const most = [0, 0];
  const least = [Infinity, Infinity];
  let isFolded = false;
  let [folded, longest, all] = [0, 0, 0];
  const turned = isAway ? -1 : 1;
  for (let t = 0; t < firm; t += 3) {
    const o = index[t]!;
    const h = index[t + 1]!;
    const v = index[t + 2]!;
    const dx = x[h]! - x[o]!;
    const dy = y[v]! - y[o]!;
    const ox = at[2 * o]!;
    const oy = at[2 * o + 1]!;
    const a = (at[2 * h]! - ox) / dx;
    const b = (at[2 * h + 1]! - oy) / dx;
    const c = (at[2 * v]! - ox) / dy;
    const d = (at[2 * v + 1]! - oy) / dy;
    // The two lengths of the ellipse that a circle in it becomes.
    // No `hypot`: thousands of these are measured for one figure.
    const p = Math.sqrt((a + d) ** 2 + (b - c) ** 2);
    const q = Math.sqrt((a - d) ** 2 + (b + c) ** 2);
    const which = beside?.[t / 3] ?? 0;
    const size = Math.abs(dx * dy);
    all += size;
    if (seams?.[t / 3] === 1) {
      const now = turned * (a * d - b * c);
      if (now < 0) folded -= now * size;
      longest = Math.max(longest, (p + q) / 2);
      continue;
    }
    most[which] = Math.max(most[which]!, (p + q) / 2);
    least[which] = Math.min(least[which]!, Math.abs(p - q) / 2);
    isFolded ||= turned * (a * d - b * c) <= 0;
  }
  return {
    ...{ most: most[0]!, least: least[0]!, isFolded },
    seams: { folded: all > 0 ? folded / all : 0, most: longest },
    beside: { most: most[1]!, least: least[1]! },
  };
}
