// The pictures of this visit: the built-in ones, those a person chose, and
// examples drawn in code. They stay in the page; a reload forgets them.
import { paintSheet } from "../theater-flow-shared/sheets.js";
import { makeCanvas } from "../theater-rig-shared/king-sheet.js";
import { canvasOf, paintStandIn, prepare } from "./figure.js";
import { backgroundOf, boxOf, withoutPlain } from "./outline.js";
import { HEIGHT, OUTLINES, paintOutline, WIDTH } from "./outlines.js";

export const BUILT_IN = Object.freeze([
  { id: "king", name: "King", heightM: 1.7 },
  { id: "jester", name: "Jester", heightM: 1.7 },
  { id: "squirrel", name: "Squirrel", heightM: 0.3 },
]);
const LANES = ["#8ab7f4", "#e5d49b", "#c99aa1", "#b4b28a", "#8fa6e0", "#99e3fe"];
const LONGEST_PX = 720;

const own = new Map();
let count = 0;

const crop = (canvas, { x, y, w, h }, k = 1) => {
  const out = makeCanvas(w * k, h * k);
  out.getContext("2d", { willReadFrequently: true }).drawImage(canvas, x, y, w, h, 0, 0, out.width, out.height);
  return out;
};
const pixels = (canvas) => canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);

/** A photo with its background becomes a card with round corners. */
function asCard(canvas) {
  const out = makeCanvas(canvas.width, canvas.height);
  const c = out.getContext("2d");
  c.roundRect(0, 0, out.width, out.height, out.width * 0.06);
  c.clip();
  c.drawImage(canvas, 0, 0);
  return out;
}

/** Keeps a picture and says what is behind the figure in it. */
function keep(canvas, name) {
  const id = `p${++count}`;
  const image = pixels(canvas);
  const background = backgroundOf(image);
  const box = boxOf(image);
  if (!box) throw new Error("empty");
  own.set(id, { name, whole: canvas, background, cut: background.kind === "none" ? crop(canvas, box) : null });
  return { from: "own", id };
}

export const backgroundOfPic = (pic) => (pic?.from === "own" && !own.get(pic.id).cut ? own.get(pic.id).background : { kind: "none" });

/** Takes an even background away and gives back the picture without it. */
export function cutOut(pic) {
  const { whole, background, name } = own.get(pic.id);
  const without = canvasOf(withoutPlain(pixels(whole), background.colour));
  return keep(without, name);
}

/** Reads a file; rejects when it is no picture that this browser opens. */
export async function readPicture(file) {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, LONGEST_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = makeCanvas(bitmap.width * k, bitmap.height * k);
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return keep(canvas, "");
}

/** Pictures to try the page with, as if they came from the phone. */
export const EXAMPLES = [
  ...["tall-hat", "beard", "dog", "arms-up", "long-hair", "small-head"].map((id) => ({ id, behind: "none", ...pick(id) })),
  { ...pick("lady"), id: "lady-white", behind: "plain", what: "White background" },
  { ...pick("plain"), id: "plain-photo", behind: "busy", what: "A photo with a garden" },
];
function pick(id) {
  const { name, what } = OUTLINES.find((o) => o.id === id);
  return { outline: id, name, what };
}

export function paintExample({ outline, behind }) {
  const canvas = makeCanvas(WIDTH, HEIGHT);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (behind === "plain") {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, WIDTH, HEIGHT);
  }
  if (behind === "busy") {
    const sky = c.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, "#9cc3df");
    sky.addColorStop(0.55, "#e3ead2");
    sky.addColorStop(0.56, "#7da35f");
    sky.addColorStop(1, "#4f7a45");
    c.fillStyle = sky;
    c.fillRect(0, 0, WIDTH, HEIGHT);
    for (const [x, y, r, colour] of [[40, 330, 90, "#5d8a4e"], [360, 300, 120, "#6b9a58"], [330, 180, 60, "#7fab68"], [60, 90, 34, "#f6e7a6"]]) {
      c.fillStyle = colour;
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fill();
    }
  }
  paintOutline(c, OUTLINES.find((o) => o.id === outline));
  return canvas;
}
export const takeExample = (id) => {
  const example = EXAMPLES.find((e) => e.id === id);
  return keep(paintExample(example), example.name);
};
export const nameOfPic = (pic) => (pic.from === "builtin" ? BUILT_IN.find((b) => b.id === pic.id).name : own.get(pic.id).name);

const sheets = new Map();
/** The built-in pictures without the empty edge, all cut to one size. */
function builtin(id) {
  if (!sheets.has(id)) {
    const { canvas, cells } = paintSheet(id);
    const all = cells.slice(0, 3).map((cell) => crop(canvas, cell));
    const boxes = all.map((p) => boxOf(pixels(p)));
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    const w = Math.max(...boxes.map((b) => b.x + b.w)) - x;
    const h = Math.max(...boxes.map((b) => b.y + b.h)) - y;
    const k = LONGEST_PX / h;
    sheets.set(id, all.map((p) => crop(p, { x, y, w, h }, k)));
  }
  return sheets.get(id);
}

const frontOf = (pic) => {
  if (pic.from === "builtin") return builtin(pic.id)[0];
  const { cut, whole } = own.get(pic.id);
  return cut ?? asCard(whole);
};
export const letterOf = (name) => (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toLocaleUpperCase("und");
export const laneOf = (id) => LANES[Number(id.slice(1)) % LANES.length];

const drawings = new Map();
const keyOf = ({ id, name, pic, back, neckAt }) => JSON.stringify(pic ? [pic.id, back?.id, neckAt] : [letterOf(name), laneOf(id)]);
/** Whether it can be drawn at once. */
export const isReady = (figure) => drawings.has(keyOf(figure));
/** What is drawn of a figure; made again only when its look changed. */
export function drawingOf({ id, name, pic, back, neckAt }) {
  const key = keyOf({ id, name, pic, back, neckAt });
  if (!drawings.has(key)) {
    if (drawings.size > 60) drawings.clear();
    const isOwn = pic?.from === "own";
    drawings.set(
      key,
      pic
        ? prepare({
            front: frontOf(pic),
            back: back && !(isOwn && !own.get(pic.id).cut) ? frontOf(back) : null,
            mouths: isOwn ? [] : builtin(pic.id).slice(1),
            neckAt,
            isCard: isOwn && !own.get(pic.id).cut,
          })
        : prepare({ front: paintStandIn(letterOf(name), laneOf(id)) }),
    );
  }
  return drawings.get(key);
}
export const hasMouths = (pic) => pic?.from === "builtin";
/** How a figure talks: with its drawn mouths where it has them. */
export const talkOf = (figure) => (hasMouths(figure.pic) ? "drawn" : figure.talk);
