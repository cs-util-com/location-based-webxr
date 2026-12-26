// The sheets of the three characters. The jester and the squirrel are quick
// stand-ins painted over the king's sheet, so that they can be told apart.
import { CELL_H, CELL_W, inked, makeCanvas, paintKingSheet } from "../theater-rig-shared/king-sheet.js";

const MOUTH = { idle: 0, "talk-a": 0.45, "talk-b": 1, beckon: 0.2 };
const MID = CELL_W / 2;
/** The king's head ends above this row; below it his body stays. */
const HEAD_ROWS = 324;
const FUR = "#c07a3e";

/** Paints the head's shape, then its face. */
function paintFace(c, skin, mouth) {
  inked(c, skin, (p) => p.ellipse(MID, 208, 104, 112, 0, 0, 7));
  for (const s of [-1, 1]) {
    inked(c, "#fff", (p) => p.ellipse(MID + s * 40, 190, 18, 22, 0, 0, 7), 4);
    inked(c, "#2b2118", (p) => p.arc(MID + s * 38, 193, 9, 0, 7), 0);
  }
  inked(c, "#7d3b2c", (p) => p.ellipse(MID, 226, 14, 11, 0, 0, 7), 4);
  inked(c, "#5a1f22", (p) => p.ellipse(MID, 266, 30, 5 + 20 * mouth, 0, 0, 7), 5);
}

const HEADS = {
  jester: {
    body: "hue-rotate(110deg)",
    paint(c, mouth) {
      paintFace(c, "#e9b98f", mouth);
      for (const [s, colour] of [[-1, "#2f8f6b"], [1, "#eeb63c"]]) {
        inked(c, colour, (p) => {
          p.moveTo(MID, 40);
          p.quadraticCurveTo(MID + s * 150, 20, MID + s * 170, 190);
          p.quadraticCurveTo(MID + s * 120, 120, MID + s * 104, 160);
          p.quadraticCurveTo(MID + s * 50, 130, MID, 134);
          p.closePath();
        });
        inked(c, "#fff3c4", (p) => p.arc(MID + s * 168, 200, 17, 0, 7), 5);
      }
    },
  },
  squirrel: {
    body: "sepia(1) saturate(2.2) hue-rotate(-14deg)",
    paint(c, mouth) {
      for (const s of [-1, 1]) inked(c, FUR, (p) => p.ellipse(MID + s * 66, 84, 28, 54, s * 0.3, 0, 7));
      paintFace(c, FUR, mouth);
      // The tail, behind everything painted so far.
      c.globalCompositeOperation = "destination-over";
      inked(c, FUR, (p) => p.ellipse(MID + 164, 640, 72, 250, 0.1, 0, 7));
    },
  },
};

/** The four-pose sheet of `king`, `jester` or `squirrel`, as `paintKingSheet`
 *  gives it. */
export function paintSheet(character) {
  const king = paintKingSheet();
  const head = HEADS[character];
  if (!head) return king;
  const canvas = makeCanvas(king.canvas.width, king.canvas.height);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  c.filter = head.body;
  c.drawImage(king.canvas, 0, 0);
  c.filter = "none";
  c.clearRect(0, 0, canvas.width, HEAD_ROWS);
  king.poses.forEach((pose, i) => {
    c.save();
    c.beginPath();
    c.rect(i * CELL_W, 0, CELL_W, CELL_H);
    c.clip();
    c.translate(i * CELL_W, 0);
    head.paint(c, MOUTH[pose]);
    c.restore();
  });
  return { ...king, canvas };
}
