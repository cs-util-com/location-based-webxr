// Where every point of the figure's mesh is at one moment. First the limbs turn
// about their joints in the picture, then the picture is bent as the theater
// shows a turn, a nod and a lean: it narrows, leans and slides its features to
// the side it looks to. Metres, radians.

/** As `src/theater/figure-warp.ts` has them; `bend.test.js` holds them to it. */
const LOOK = { squash: { body: 0.24, head: 0.08 }, skew: 0.035, reach: 0.015 };
export const SLIDE = { body: 0.2, head: 0.34 };
const BODY_SQUASH = 0.15;
/** Softer than the theater's: a head that ends at its own chin is short, and
 *  there the theater's nod pushes the mouth into the neck. */
export const NOD = { down: { squash: 0.3, slide: 0.2 }, up: { squash: 0.2, slide: 0.2 }, mostSlide: 0.1 };
const TALK = { stretch: 0.1, lean: 0.05, rise: 0.014, sway: 5 };
const AWAY = { on: Math.cos((110 * Math.PI) / 180), off: Math.cos((95 * Math.PI) / 180) };

const lerp = (a, b, k) => a + (b - a) * k;

/**
 * @param {{ sizeM: number, neck: number[], headH: number, joints:
 *   Record<string, number[][]>, points: object[] }} mesh places in metres from
 *   between the feet. `joints[limb]` is `[root, middle]`. A point is `{ x, y,
 *   head, inside, insideHead, room, pulls }`; `pulls` lists `[limb, root,
 *   middle, down]`: how much of the limb's turn, of its bend and of its lift
 *   the point takes. `nod`: how strongly a nod shows
 * @returns {(m: object, toViewer: number, set: (i: number, x: number,
 *   y: number) => void, noMouth?: boolean) => { isAway: boolean }}
 */
export function createBend({ sizeM, neck: [neckX, neckY], headH, joints, points, nod: look = NOD }) {
  let isAway = false;
  return (m, toViewer, set, noMouth = true) => {
    const headTurn = m.headYaw - toViewer - Math.PI;
    const bodyTurn = m.bodyYaw - toViewer - Math.PI;
    const [headSide, headFace] = [Math.sin(headTurn), Math.cos(headTurn)];
    const [bodySide, bodyFace] = [Math.sin(bodyTurn), Math.cos(bodyTurn)];
    isAway = headFace < (isAway ? AWAY.off : AWAY.on);
    const mirror = isAway ? -1 : 1;
    const loud = noMouth ? (m.loud ?? 0) : 0;
    const headTilt = m.headPitch * headSide - m.headRoll * headFace + TALK.lean * loud * Math.sin(TALK.sway * (m.time ?? 0));
    const bodyTilt = m.bodyPitch * bodySide - m.bodyRoll * bodyFace + (m.rock ?? 0);
    const towards = -m.headPitch * headFace - m.headRoll * headSide;
    const { squash: nodSquash } = m.headPitch > 0 ? look.up : look.down;
    const { slide: nodSlide } = towards < 0 ? look.up : look.down;
    const nod = Math.max(-look.mostSlide, Math.min(look.mostSlide, nodSlide * towards));
    const headTall = (1 - nodSquash * Math.abs(m.headPitch * headFace)) * (1 + TALK.stretch * loud);
    const tall = (1 + TALK.rise * loud) * (1 + (m.breath ?? 0)) * (1 + m.bob / sizeM) * (1 + BODY_SQUASH * m.bodyPitch * Math.abs(bodyFace));
    const wide = 1 - (2 * m.bob) / sizeM;
    const [sinBody, cosBody] = [Math.sin(bodyTilt), Math.cos(bodyTilt)];

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      let [px, py] = [p.x, p.y];
      for (const [limb, root, middle, down] of p.pulls) {
        const { swing, bend, lift } = m.limbs[limb];
        const [a, b] = joints[limb];
        // Seen from behind the picture is the other way round.
        for (const [[jx, jy], turn] of [[b, mirror * bend * middle], [a, mirror * swing * root]]) {
          if (turn === 0) continue;
          const [dx, dy, s, c] = [px - jx, py - jy, Math.sin(turn), Math.cos(turn)];
          px = jx + dx * c - dy * s;
          py = jy + dx * s + dy * c;
        }
        py += lift * down;
      }
      const side = lerp(bodySide, headSide, p.head);
      const slid = mirror * px + lerp(SLIDE.body, SLIDE.head, p.head) * side * p.room;
      const x = slid * (1 - lerp(LOOK.squash.body, LOOK.squash.head, p.head) * Math.abs(side)) * wide;
      let y = py - neckY;
      if (y > 0) y = (y - nod * headH * p.inside * p.insideHead * p.head) * lerp(1, headTall, p.head);
      // The head turns about the neck, the whole figure about its feet.
      const tilt = (headTilt - bodyTilt) * p.head;
      const pivot = mirror * neckX;
      const bentX = pivot + (x - pivot) * Math.cos(tilt) - y * Math.sin(tilt);
      const bentY = (x - pivot) * Math.sin(tilt) + y * Math.cos(tilt);
      const leant = bentX + LOOK.skew * bodySide * p.y + LOOK.reach * sizeM * headSide * p.head;
      const high = (bentY + neckY + m.headLag * p.head) * tall;
      set(i, leant * cosBody - high * sinBody, leant * sinBody + high * cosBody);
    }
    return { isAway };
  };
}
