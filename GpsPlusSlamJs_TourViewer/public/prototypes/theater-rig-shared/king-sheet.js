// The four-pose sheet the theater-rig prototypes cut their figure from: a
// king painted in code, in the layout the character maker writes (one row of
// four equal cells: idle, talk-a, talk-b, beckon, on transparent ground).
// The picture is what a viewer in front of the king sees, so the king's right
// hand is on the picture's left.

export const POSES = ["idle", "talk-a", "talk-b", "beckon"];

/** One cell, px. The cell's full height is the figure's height in metres. */
export const CELL_W = 512;
export const CELL_H = 1024;

/** Heights in a cell as parts of it, from the TOP. The head (crown to beard)
 *  ends above `neck`, the narrowest row; the shoulders start below it. */
export const KING_LAYOUT = Object.freeze({
  crownTop: 0.03,
  headCentre: 0.2,
  chin: 0.32,
  neck: 0.33,
  shoulders: 0.345,
});

export const KING_COLOURS = Object.freeze({
  ink: "#2b2118",
  skin: "#e9b98f",
  cheek: "#d98d6c",
  hair: "#8d8a86",
  hairDark: "#6f6b67",
  gold: "#eeb63c",
  goldDark: "#b97f1e",
  gem: "#c8374a",
  robe: "#8e2437",
  robeDark: "#6b1828",
  tunic: "#2f4d80",
  ermine: "#f4eee0",
  paper: "#fbf8f2",
  card: "#a98c66",
});

const K = KING_COLOURS;

export function makeCanvas(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

/** Fills and inks the path that `trace` draws. */
export function inked(ctx, fill, trace, line = 7) {
  ctx.beginPath();
  trace(ctx);
  ctx.fillStyle = fill;
  ctx.fill();
  if (line > 0) {
    ctx.lineWidth = line;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = K.ink;
    ctx.stroke();
  }
}

/** The king's crown, its band's middle at (x, y), `w` wide. */
export function paintCrown(ctx, x, y, w) {
  const h = w * 0.42;
  inked(ctx, K.gold, (c) => {
    c.moveTo(x - w / 2, y + h * 0.3);
    c.lineTo(x - w * 0.56, y - h * 0.62);
    c.lineTo(x - w * 0.26, y - h * 0.12);
    c.lineTo(x, y - h);
    c.lineTo(x + w * 0.26, y - h * 0.12);
    c.lineTo(x + w * 0.56, y - h * 0.62);
    c.lineTo(x + w / 2, y + h * 0.3);
    c.quadraticCurveTo(x, y + h * 0.5, x - w / 2, y + h * 0.3);
  });
  for (const [dx, colour] of [[-0.3, K.robe], [0, K.gem], [0.3, K.robe]]) {
    inked(ctx, colour, (c) => c.arc(x + dx * w, y + h * 0.18, w * 0.05, 0, 7), 4);
  }
}

/** The king's head from the front, in a cell at x = 0; `mouth` 0 to 1. */
export function paintKingHead(ctx, mouth = 0) {
  const x = CELL_W / 2;
  // Hair behind, then the face, the beard, the features, the crown.
  inked(ctx, K.hair, (c) => c.roundRect(x - 118, 140, 236, 130, 60));
  inked(ctx, K.skin, (c) => c.ellipse(x, 208, 96, 98, 0, 0, 7));
  inked(ctx, K.hair, (c) => {
    c.moveTo(x - 104, 212);
    c.quadraticCurveTo(x - 98, 300, x, 322);
    c.quadraticCurveTo(x + 98, 300, x + 104, 212);
    c.quadraticCurveTo(x + 60, 246, x, 236);
    c.quadraticCurveTo(x - 60, 246, x - 104, 212);
  });
  inked(ctx, "#5a1f22", (c) => c.ellipse(x, 266, 26, 5 + 17 * mouth, 0, 0, 7), 5);
  for (const s of [-1, 1]) {
    ctx.fillStyle = K.cheek;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(x + s * 62, 218, 17, 0, 7);
    ctx.fill();
    ctx.globalAlpha = 1;
    inked(ctx, "#fff", (c) => c.ellipse(x + s * 36, 192, 15, 18, 0, 0, 7), 4);
    inked(ctx, K.ink, (c) => c.arc(x + s * 35, 194, 7, 0, 7), 0);
    inked(ctx, K.hairDark, (c) => c.ellipse(x + s * 38, 163, 24, 7, s * 0.16, 0, 7), 4);
    // The moustache's halves meet under the nose.
    inked(ctx, K.hairDark, (c) => c.ellipse(x + s * 27, 245, 32, 11, s * 0.24, 0, 7), 5);
  }
  inked(ctx, K.skin, (c) => c.ellipse(x, 222, 13, 18, 0, 0, 7), 5);
  paintCrown(ctx, x, 120, 208);
}

function paintArm(ctx, from, elbow, hand) {
  for (const [width, colour] of [[66, K.ink], [52, K.robe]]) {
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.quadraticCurveTo(...elbow, ...hand);
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
  inked(ctx, K.ermine, (c) => c.arc(...hand, 31, 0, 7));
  const reach = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]);
  const palm = [hand[0] + 34 * Math.cos(reach), hand[1] + 34 * Math.sin(reach)];
  inked(ctx, K.skin, (c) => c.arc(...palm, 24, 0, 7));
}

function paintBody(ctx, pose) {
  const x = CELL_W / 2;
  for (const s of [-1, 1]) {
    inked(ctx, K.ink, (c) => c.ellipse(x + s * 48, 990, 52, 22, 0, 0, 7));
  }
  inked(ctx, K.skin, (c) => c.rect(x - 32, 300, 64, 70));
  // The robe, the tunic between its edges, the ermine hem and collar.
  inked(ctx, K.robe, (c) => {
    c.moveTo(x - 100, 372);
    c.quadraticCurveTo(x - 150, 640, x - 176, 962);
    c.quadraticCurveTo(x, 1000, x + 176, 962);
    c.quadraticCurveTo(x + 150, 640, x + 100, 372);
    c.closePath();
  });
  inked(ctx, K.tunic, (c) => {
    c.moveTo(x - 40, 390);
    c.lineTo(x - 66, 968);
    c.quadraticCurveTo(x, 982, x + 66, 968);
    c.lineTo(x + 40, 390);
    c.closePath();
  });
  inked(ctx, K.gold, (c) => c.rect(x - 58, 600, 116, 34));
  inked(ctx, K.gem, (c) => c.arc(x, 617, 15, 0, 7), 5);
  inked(ctx, K.ermine, (c) => {
    c.moveTo(x - 176, 926);
    c.quadraticCurveTo(x, 968, x + 176, 926);
    c.lineTo(x + 180, 968);
    c.quadraticCurveTo(x, 1008, x - 180, 968);
    c.closePath();
  });

  const swing = { idle: 0, "talk-a": 26, "talk-b": -22, beckon: 0 }[pose];
  paintArm(ctx, [x + 104, 420], [x + 190, 540], [x + 128, 660 - swing]);
  if (pose === "beckon") {
    paintArm(ctx, [x - 104, 420], [x - 214, 560], [x - 196, 432]);
  } else {
    paintArm(ctx, [x - 104, 420], [x - 190, 540], [x - 128, 660 + swing]);
  }

  inked(ctx, K.ermine, (c) => {
    c.moveTo(x - 46, 354);
    c.quadraticCurveTo(x - 150, 366, x - 146, 432);
    c.quadraticCurveTo(x, 524, x + 146, 432);
    c.quadraticCurveTo(x + 150, 366, x + 46, 354);
    c.quadraticCurveTo(x, 384, x - 46, 354);
  });
  ctx.fillStyle = K.ink;
  for (const [dx, y] of [[-104, 416], [-54, 442], [0, 452], [54, 442], [104, 416]]) {
    ctx.fillRect(x + dx - 4, y - 9, 8, 20);
  }
}

/**
 * The sheet every rig gets.
 * @returns {{ canvas: HTMLCanvasElement, cells: {x,y,w,h}[], poses: string[],
 *   layout: typeof KING_LAYOUT }} `cells[i]` is the cell of `poses[i]`, px
 */
export function paintKingSheet() {
  const canvas = makeCanvas(CELL_W * POSES.length, CELL_H);
  // A rig may read the pixels to find where to cut.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const mouth = { idle: 0, "talk-a": 0.45, "talk-b": 1, beckon: 0.2 };
  POSES.forEach((pose, i) => {
    ctx.save();
    ctx.translate(i * CELL_W, 0);
    paintBody(ctx, pose);
    paintKingHead(ctx, mouth[pose]);
    ctx.restore();
  });
  const cells = POSES.map((_, i) => ({ x: i * CELL_W, y: 0, w: CELL_W, h: CELL_H }));
  return { canvas, cells, poses: POSES, layout: KING_LAYOUT };
}

/**
 * `rect` of a picture as a die-cut piece: a white cut edge around it (front),
 * and the same outline as bare card (back, already mirrored, so it fits a
 * plane that is seen from behind). Both canvases are `pad` px larger than
 * `rect` on every side.
 */
export function dieCut(source, rect, pad = 14) {
  const w = rect.w + 2 * pad;
  const h = rect.h + 2 * pad;
  const piece = makeCanvas(w, h);
  piece.getContext("2d").drawImage(source, rect.x, rect.y, rect.w, rect.h, pad, pad, rect.w, rect.h);
  const filled = (colour) => {
    const c = makeCanvas(w, h);
    const ctx = c.getContext("2d");
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      ctx.drawImage(piece, Math.cos(a) * (pad - 2), Math.sin(a) * (pad - 2));
    }
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    return c;
  };
  const front = filled(K.paper);
  front.getContext("2d").drawImage(piece, 0, 0);
  const back = makeCanvas(w, h);
  const ctx = back.getContext("2d");
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(filled(K.card), 0, 0);
  return { front, back, pad };
}
