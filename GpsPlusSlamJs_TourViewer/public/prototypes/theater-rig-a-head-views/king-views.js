// The king seen from more sides than his sheet shows, painted in the sheet's
// style: his head and his body at any angle, each a flat picture of its own.
// `angle` is how far he is turned from the viewer (0 front, PI back), always
// with his nose towards the picture's right; the rig mirrors the other side.
import { CELL_H, CELL_W, KING_COLOURS as K, inked, makeCanvas, paintCrown } from "../theater-rig-shared/king-sheet.js";

const X = CELL_W / 2;
/** The row where the body's picture starts. */
export const NECK_TOP = 262;
const EYE_AT = 0.42;
/** How far the face slides on the head when he looks up or down, px. */
const FACE_SLIDE = 18;
const HAIR_FROM = 1.2;

/** Half the width of something `side` wide and `depth` deep, turned. */
const turned = (side, depth, angle) => Math.hypot(side * Math.cos(angle), depth * Math.sin(angle));

function canvasOfCell() {
  const canvas = makeCanvas(CELL_W, CELL_H);
  return [canvas, canvas.getContext("2d")];
}

/** The neck is the body's: it reaches up behind the head, so that a raised
 *  or tilted head shows neck and neither a gap nor a cut edge across it. */
function paintNeck(ctx) {
  inked(ctx, K.skin, (c) => c.rect(X - 32, NECK_TOP, 64, 370 - NECK_TOP));
}

function paintBeard(ctx, s, c) {
  // From the ear's side, down to a tip that juts forward, up to the lips.
  const ear = X - 104 * c;
  const tip = X + 58 * s;
  const lips = X + 104 * Math.max(s, c);
  const lipsY = 212 + 28 * s;
  inked(ctx, K.hair, (p) => {
    p.moveTo(ear, 212);
    p.quadraticCurveTo(ear + 12, 300, tip, 322);
    p.quadraticCurveTo(lips + 14 * s, 306 - 6 * c, lips, lipsY);
    p.quadraticCurveTo(X + 60 * Math.max(s, c), 248, X + 30 * s, 240);
    p.quadraticCurveTo(ear + 30, 240, ear, 212);
  });
}

function paintFeatures(ctx, angle) {
  const s = Math.sin(angle);
  for (const side of [1, -1]) {
    const at = angle + side * EYE_AT;
    if (Math.cos(at) < 0.2) continue;
    const flat = Math.max(0.62, Math.cos(at));
    const x = X + 86 * Math.sin(at);
    inked(ctx, "#fff", (c) => c.ellipse(x, 192, 16 * flat, 18, 0, 0, 7), 4);
    inked(ctx, K.ink, (c) => c.arc(x + 5 * s, 194, 7, 0, 7), 0);
    inked(ctx, K.hairDark, (c) => c.ellipse(x + 2 * s, 163, 25 * flat, 7, side * 0.16, 0, 7), 4);
  }
  ctx.fillStyle = K.cheek;
  ctx.globalAlpha = 0.5;
  for (const at of [angle - 0.75, angle + 0.75]) {
    if (Math.cos(at) < 0.5) continue;
    ctx.beginPath();
    ctx.arc(X + 86 * Math.sin(at), 218, 17, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const mouth = X + 80 * s;
  inked(ctx, "#5a1f22", (c) => c.ellipse(mouth, 268, 26 * Math.max(0.5, Math.cos(angle)), 5, 0, 0, 7), 5);
  if (Math.cos(angle) > 0.3) {
    inked(ctx, K.hairDark, (c) => c.ellipse(mouth + 26, 246, 20, 10, 0.26, 0, 7), 5);
  }
  inked(ctx, K.hairDark, (c) => c.ellipse(mouth - 26 + 10 * s, 247, 32, 11, -0.24, 0, 7), 5);
  // The nose breaks the outline: from the side it says which way he looks.
  inked(ctx, K.skin, (c) => c.ellipse(X + 102 * s, 220, 13 + 10 * s, 17, 0.2 * s, 0, 7), 5);
}

/** His head without the neck, turned by `angle`; `tilt` 1 looks up, -1 down. */
export function paintHeadView(angle, tilt = 0) {
  const [canvas, ctx] = canvasOfCell();
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  const facing = c > -0.2;
  inked(ctx, K.hair, (p) => p.roundRect(X - 118, 140, 226 - 30 * s, 140, 60));
  inked(ctx, K.skin, (p) => p.ellipse(X + 8 * s, 208, 96, 98, 0, 0, 7));
  ctx.save();
  ctx.translate(0, -FACE_SLIDE * tilt);
  if (c > -0.95) paintBeard(ctx, s, facing ? c : 0);
  if (facing) paintFeatures(ctx, angle);
  ctx.restore();
  // The hair at his back comes round in front of the cheek as he turns away.
  const edge = X + 112 * Math.sin(Math.min(Math.PI / 2, angle - HAIR_FROM));
  if (edge > X - 90) {
    inked(ctx, K.hair, (p) => p.roundRect(X - 118, 128, edge - X + 118, 164, [40, 30, 44, 60]));
    ctx.beginPath();
    for (let x = X - 84; x < edge - 24; x += 34) {
      ctx.moveTo(x, 176);
      ctx.quadraticCurveTo(x - 8, 226, x + 3, 268);
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = K.hairDark;
    ctx.stroke();
  }
  if (Math.abs(c) < 0.9) {
    inked(ctx, K.skin, (p) => p.ellipse(X - 100 * c + 4 * s, 212, 13, 20, 0, 0, 7), 5);
  }
  paintCrown(ctx, X, 120, 208);
  return canvas;
}

function paintArm(ctx, side, s, c) {
  // `side` +1 is his right arm, on the picture's left from the front.
  const place = (out, forward) => X - side * out * c + forward * s;
  const from = [place(100, 0), 420];
  const elbow = [place(186, -34), 548];
  const hand = [place(124, 74), 655];
  for (const [width, colour] of [[66, K.ink], [52, K.robe]]) {
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.quadraticCurveTo(...elbow, ...hand);
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
  inked(ctx, K.ermine, (p) => p.arc(...hand, 31, 0, 7));
  const reach = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]);
  inked(ctx, K.skin, (p) => p.arc(hand[0] + 34 * Math.cos(reach), hand[1] + 34 * Math.sin(reach), 24, 0, 7));
}

/** His body from the neck down, turned by `angle`. */
export function paintBodyView(angle) {
  const [canvas, ctx] = canvasOfCell();
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  // An arm is in front of the robe when it is on the viewer's side of him.
  const inFront = (side) => side * 124 * s + 74 * c > 0;
  for (const side of [-1, 1]) {
    inked(ctx, K.ink, (p) => p.ellipse(X - side * 48 * c + 44 * s, 990, 52 + 14 * s, 22, 0, 0, 7));
  }
  paintNeck(ctx);
  for (const side of [-1, 1]) if (!inFront(side)) paintArm(ctx, side, s, c);

  const top = turned(100, 74, angle);
  const mid = turned(150, 118, angle);
  const hem = turned(176, 140, angle);
  inked(ctx, K.robe, (p) => {
    p.moveTo(X - top, 372);
    p.quadraticCurveTo(X - mid, 640, X - hem, 962);
    p.quadraticCurveTo(X, 1000, X + hem, 962);
    p.quadraticCurveTo(X + mid, 640, X + top, 372);
    p.closePath();
  });
  // The tunic between the robe's edges, as far round as it still shows.
  const near = Math.sin(angle - 0.4);
  const far = Math.sin(Math.min(Math.PI / 2, angle + 0.4));
  if (Math.cos(angle - 0.4) > 0) {
    const middle = (top + mid) / 2;
    inked(ctx, K.tunic, (p) => {
      p.moveTo(X + near * top, 390);
      p.quadraticCurveTo(X + near * mid, 640, X + near * hem, 966);
      p.lineTo(X + far * hem, 966);
      p.quadraticCurveTo(X + far * mid, 640, X + far * top, 390);
      p.closePath();
    });
    inked(ctx, K.gold, (p) => p.rect(X + near * middle, 600, (far - near) * middle + 4, 34));
  } else {
    // From behind: the folds of the robe.
    ctx.beginPath();
    for (const fold of [-0.55, 0, 0.55]) {
      const x = Math.sin(angle - Math.PI + fold);
      ctx.moveTo(X + x * top * 0.8, 520);
      ctx.quadraticCurveTo(X + x * mid * 0.9, 700, X + x * hem, 930);
    }
    ctx.lineWidth = 7;
    ctx.strokeStyle = K.robeDark;
    ctx.stroke();
  }
  inked(ctx, K.ermine, (p) => {
    p.moveTo(X - hem, 926);
    p.quadraticCurveTo(X, 968, X + hem, 926);
    p.lineTo(X + hem + 4, 968);
    p.quadraticCurveTo(X, 1008, X - hem - 4, 968);
    p.closePath();
  });
  for (const side of [-1, 1]) if (inFront(side)) paintArm(ctx, side, s, c);

  const cape = turned(146, 112, angle);
  inked(ctx, K.ermine, (p) => {
    p.moveTo(X - 46, 354);
    p.quadraticCurveTo(X - cape, 366, X - cape, 432);
    p.quadraticCurveTo(X, 524, X + cape, 432);
    p.quadraticCurveTo(X + cape, 366, X + 46, 354);
    p.quadraticCurveTo(X, 384, X - 46, 354);
  });
  ctx.fillStyle = K.ink;
  for (const [part, y] of [[-0.71, 416], [-0.37, 442], [0, 452], [0.37, 442], [0.71, 416]]) {
    ctx.fillRect(X + part * cape - 4, y - 9, 8, 20);
  }
  return canvas;
}

/** The body as the sheet has it, on the same long neck. */
export function frontBody(sheet) {
  const [canvas, ctx] = canvasOfCell();
  const cell = sheet.cells[0];
  const cut = Math.round(sheet.layout.neck * cell.h);
  paintNeck(ctx);
  ctx.clearRect(0, cut, CELL_W, CELL_H);
  ctx.drawImage(sheet.canvas, cell.x, cell.y + cut, cell.w, cell.h - cut, 0, cut, cell.w, cell.h - cut);
  return canvas;
}
