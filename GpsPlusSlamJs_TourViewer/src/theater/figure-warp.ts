/**
 * The figure as one picture on a small grid that is bent. The picture always
 * stands square to the viewer, so it is never seen as a thin card; where the
 * figure looks is drawn into it: it narrows a little, leans and slides its
 * features towards the side it looks to.
 *
 * Sidecar: `figure-warp.ts.md`.
 */

import { MathUtils } from "three";
import type { OutlineRow } from "./figure-picture";
import type { createHeadBodyMap } from "./head-body-map";
import { SILENT, type Talk } from "./talk-motion";

type Channels = ReturnType<ReturnType<typeof createHeadBodyMap>>;

/** Heights in a figure's picture as parts of it, from the top. */
export interface FigureLayout {
  readonly crownTop: number;
  /** The narrowest row, below the head. */
  readonly neck: number;
  /** The neck's middle, to the right of the picture's middle; 0 unless
   *  given. */
  readonly neckX?: number;
}

/** How strongly a quarter turn shows; body and head apart. */
const LOOK = {
  /** How much narrower: a real card would be gone (1). */
  squash: { body: 0.24, head: 0.08 },
  /** Lean of the picture towards the side it looks to, part of the height. */
  skew: 0.035,
  /** How far the head is carried on over the shoulders, part of the height. */
  reach: 0.015,
  /** Features against the outline, part of the half width. Above 0.5 the
   *  picture would fold over itself. */
  slide: { body: 0.2, head: 0.34 },
} as const;
/** A nod along the viewer's line of sight, per radian: how much the head
 *  shortens, and how far the face slides in it (parts of the head's height).
 *  Looking up shortens it as well: a head that grew instead had a face that
 *  was clearly too long from 25 degrees on. */
const NOD = {
  down: { squash: 0.42, slide: 0.42 },
  up: { squash: 0.2, slide: 0.35 },
  bodySquash: 0.15,
  /** A slide by a quarter of the head's height folds the crown or the chin
   *  over itself, and a nod and a lean at once add up: it ends here. A nod
   *  alone gets here at 27 degrees down and at 33 up. */
  mostSlide: 0.2,
} as const;
/** The head bends off the body from here up to the neck, part of the height. */
const BEND_BELOW_NECK = 0.06;
/** It gets narrower by this many times what the bob makes it taller. */
const BOB_NARROWS = 2;
/** It shows its back past the first angle and its face again below the
 *  second, so a glance along the border does not flicker. */
const AWAY_DEG = { on: 110, off: 95 } as const;

const { clamp, lerp, smoothstep, degToRad } = MathUtils;

interface WarpOptions {
  readonly sizeM: number;
  readonly layout: FigureLayout;
  /** The grid's points, metres: x from the middle, y from the feet. */
  readonly points: readonly { readonly x: number; readonly y: number }[];
  /** How much of the head's movement each point takes, 0 to 1; all of it
   *  unless given. A raised arm beside the head takes none. */
  readonly shares?: readonly number[];
  /** The outline at a height above the feet, metres. */
  readonly outlineAt: (y: number) => OutlineRow;
  /** That of the head alone; the same unless given. */
  readonly headOutlineAt?: (y: number) => OutlineRow;
}

/**
 * Bends the grid for a figure that moves by `channels` and is seen from
 * `toViewer`, the yaw of the way to the viewer. `set` gets each point's place;
 * the result says whether the figure shows its back. `talk` is what a voice
 * does to a figure without mouths; nothing unless given.
 */
export type FigureWarp = (
  channels: Channels,
  toViewer: number,
  set: (i: number, x: number, y: number) => void,
  talk?: Talk,
) => { readonly isAway: boolean };

export function createFigureWarp({
  sizeM,
  layout,
  points,
  shares,
  outlineAt,
  headOutlineAt = outlineAt,
}: WarpOptions): FigureWarp {
  const neckY = sizeM * (1 - layout.neck);
  const crownY = sizeM * (1 - layout.crownTop);
  const headH = crownY - neckY;
  const bendM = BEND_BELOW_NECK * sizeM;
  /** 1 in the middle of the row, 0 on the outline: the outline holds. */
  const insideOf = ({ mid, half }: OutlineRow, x: number): number =>
    half > 0 ? Math.max(0, 1 - ((x - mid) / half) ** 2) : 0;
  const grid = points.map(({ x, y }, i) => {
    const whole = outlineAt(y);
    const own = headOutlineAt(y);
    const inside = insideOf(own, x);
    /** 1 on the head, 0 on the body, a soft bend between. */
    const high = smoothstep(y, neckY - bendM, neckY);
    const share = shares?.[i] ?? 1;
    const head = high * share;
    // A raised arm has no features that slide: it would bend in itself.
    const body = whole.half * insideOf(whole, x) * (1 - high * (1 - share));
    const up = ((y - neckY) / headH) * 2 - 1;
    return {
      x,
      y,
      head,
      inside,
      /** How far it could slide. */
      room: lerp(body, own.half * inside, head),
      insideHead: Math.max(0, 1 - up * up),
    };
  });
  let isAway = false;

  return (m, toViewer, set, talk = SILENT) => {
    // Against the viewer: 0 looks at them, + looks to the picture's right.
    const headTurn = m.headYaw - toViewer - Math.PI;
    const bodyTurn = m.bodyYaw - toViewer - Math.PI;
    const headSide = Math.sin(headTurn);
    const headFace = Math.cos(headTurn);
    const bodySide = Math.sin(bodyTurn);
    const bodyFace = Math.cos(bodyTurn);
    const border = isAway ? AWAY_DEG.off : AWAY_DEG.on;
    isAway = headFace < Math.cos(degToRad(border));
    // Seen from behind, the outline is the other way round.
    const mirror = isAway ? -1 : 1;

    // A nod or a lean is a turn in the picture as far as it happens across
    // the viewer's line of sight, and a squash as far as it happens along.
    const headTilt = m.headPitch * headSide - m.headRoll * headFace + talk.lean;
    const bodyTilt = m.bodyPitch * bodySide - m.bodyRoll * bodyFace;
    const towards = -m.headPitch * headFace - m.headRoll * headSide;
    const { squash: nodSquash } = m.headPitch > 0 ? NOD.up : NOD.down;
    // By the way the face goes, which a lean moves as well: where this
    // changes, the way is 0, so a head that trembles about level never jumps.
    const { slide: nodSlide } = towards < 0 ? NOD.up : NOD.down;
    const nod = clamp(nodSlide * towards, -NOD.mostSlide, NOD.mostSlide);
    const headTall =
      (1 - nodSquash * Math.abs(m.headPitch * headFace)) * (1 + talk.stretch);
    const tall =
      (1 + talk.rise) *
      (1 + m.bob / sizeM) *
      (1 + NOD.bodySquash * m.bodyPitch * Math.abs(bodyFace));
    const wide = 1 - (BOB_NARROWS * m.bob) / sizeM;
    const sinBody = Math.sin(bodyTilt);
    const cosBody = Math.cos(bodyTilt);

    grid.forEach((p, i) => {
      const side = lerp(bodySide, headSide, p.head);
      const slide = lerp(LOOK.slide.body, LOOK.slide.head, p.head);
      const squash = lerp(LOOK.squash.body, LOOK.squash.head, p.head);
      const slid = mirror * p.x + slide * side * p.room;
      const x = slid * (1 - squash * Math.abs(side)) * wide;
      let y = p.y - neckY;
      if (y > 0) {
        y -= nod * headH * p.inside * p.insideHead * p.head;
        y *= lerp(1, headTall, p.head);
      }
      // The head turns about the neck, the whole figure about its feet.
      const tilt = (headTilt - bodyTilt) * p.head;
      const bentX = x * Math.cos(tilt) - y * Math.sin(tilt);
      const bentY = x * Math.sin(tilt) + y * Math.cos(tilt);
      const leant =
        bentX +
        LOOK.skew * bodySide * p.y +
        LOOK.reach * sizeM * headSide * p.head;
      const high = (bentY + neckY + m.headLag * p.head) * tall;
      set(
        i,
        leant * cosBody - high * sinBody,
        leant * sinBody + high * cosBody,
      );
    });
    return { isAway };
  };
}
