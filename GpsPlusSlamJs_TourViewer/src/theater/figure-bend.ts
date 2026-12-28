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
}

const HANGS: LimbTurn = Object.freeze({ upper: 0, lower: 0 });
/** As it was drawn. */
export const AT_REST: Moment = Object.freeze({
  ...{ turn: 0, headTurn: 0, nod: 0, tilt: 0, lean: 0 },
  limbs: Object.freeze({ armR: HANGS, armL: HANGS, legR: HANGS, legL: HANGS }),
  lift: Object.freeze({ legR: 0, legL: 0 }),
  ...{ hop: 0, stretch: 0, rise: 0 },
});

/** As `figure-warp.ts` has them; a test holds them to it. */
const LOOK = {
  squash: { body: 0.24, head: 0.08 },
  skew: 0.035,
  reach: 0.015,
  slide: { body: 0.2, head: 0.34 },
} as const;
/** Softer than in `figure-warp.ts`: a head that ends at its own chin is
 *  short, and there a stronger nod pushes the mouth into the neck. */
const NOD = {
  down: { squash: 0.3, slide: 0.2 },
  up: { squash: 0.2, slide: 0.2 },
  mostSlide: 0.1,
} as const;
/** Further round than this it shows its back. */
const AWAY = Math.cos(MathUtils.degToRad(100));

export const isAwayAt = ({ headTurn }: Pick<Moment, "headTurn">): boolean =>
  Math.cos(headTurn) < AWAY;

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
  const { count, x, y, bones, shares, head, room, inside, down } = skin;
  const { neck, hips, headH, joints } = skin;
  const { nod } = m;
  // Seen from behind the picture is the other way round.
  const mirror = isAwayAt(m) ? -1 : 1;
  const [headSide, headFace] = [Math.sin(m.headTurn), Math.cos(m.headTurn)];
  const bodySide = Math.sin(m.turn);
  const { squash, slide } = nod > 0 ? NOD.up : NOD.down;
  const slides =
    MathUtils.clamp(-slide * nod * headFace, -NOD.mostSlide, NOD.mostSlide) *
    headH;
  const headTall =
    (1 - squash * Math.abs(nod * headFace)) * (1 + m.stretch) - 1;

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

  const { legR, legL } = down;
  for (let i = 0; i < count; i++) {
    const h = head[i]!;
    const side = bodySide + (headSide - bodySide) * h;
    const px =
      x[i]! +
      mirror *
        (LOOK.slide.body + (LOOK.slide.head - LOOK.slide.body) * h) *
        side *
        room[i]!;
    let py = y[i]! + legR[i]! * m.lift.legR + legL[i]! * m.lift.legL;
    const over = py - neck[1];
    if (over > 0) py += h * (headTall * over - slides * inside[i]!);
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
      1 -
      (LOOK.squash.body + (LOOK.squash.head - LOOK.squash.body) * h) *
        Math.abs(side);
    out[2 * i] =
      mirror * bx * narrow +
      LOOK.skew * bodySide * by +
      LOOK.reach * headSide * h;
    out[2 * i + 1] = by * (1 + m.rise);
  }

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
export interface Strain {
  /** The longest that a length in one of them became, times its own. */
  readonly most: number;
  /** The shortest. */
  readonly least: number;
  /** One of them lies the other way round. */
  readonly isFolded: boolean;
}

/** How far the mesh is stretched, pressed and folded at the places `at`. */
export function strainOf(
  { index, x, y }: Pick<FigureSkin, "index" | "x" | "y">,
  at: Float32Array,
  isAway = false,
): Strain {
  let most = 0;
  let least = Infinity;
  let isFolded = false;
  const turned = isAway ? -1 : 1;
  for (let t = 0; t < index.length; t += 3) {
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
    most = Math.max(most, (p + q) / 2);
    least = Math.min(least, Math.abs(p - q) / 2);
    isFolded ||= turned * (a * d - b * c) <= 0;
  }
  return { most, least, isFolded };
}
