// Draws a figure from one flat picture: the head apart from the body, so that
// it nods, leans and talks. Plain 2D canvas.
import { makeCanvas } from "../theater-rig-shared/king-sheet.js";
import { backOf, findHead, headAt } from "./outline.js";

/** The white paper edge around a figure, part of its height. */
const RIM = 0.011;
/** What of the head stays on the body behind it, so that no gap opens. */
const UNDER = 0.05;
const INSIDE = "#5a1f22";
const PAPER = "#fbf8f2";

/** Where each effect ends at full loudness. The head's height is 1. */
export const TALK = Object.freeze({
  nod: { stretch: 0.1, tilt: 0.05, body: 0.014 },
  open: { lift: 0.12, hinge: 0.08, tilt: 0.02, body: 0.004 },
});

const pixelsOf = (canvas) => canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
export function canvasOf({ width, height, data }) {
  const canvas = makeCanvas(width, height);
  canvas.getContext("2d", { willReadFrequently: true }).putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}

/** The picture on white paper that is cut out a little larger. */
function withRim(canvas) {
  const pad = Math.max(3, Math.round(canvas.height * RIM));
  const front = makeCanvas(canvas.width + 2 * pad, canvas.height + 2 * pad);
  const c = front.getContext("2d");
  for (let i = 0; i < 12; i++) c.drawImage(canvas, pad + pad * 0.85 * Math.cos((i * Math.PI) / 6), pad + pad * 0.85 * Math.sin((i * Math.PI) / 6));
  c.globalCompositeOperation = "source-in";
  c.fillStyle = PAPER;
  c.fillRect(0, 0, front.width, front.height);
  c.globalCompositeOperation = "source-over";
  c.drawImage(canvas, pad, pad);
  return { front, inner: canvas, pad };
}

/** Makes something when it is first asked for, and once. */
function late(make) {
  let made;
  return () => (made ??= make());
}

/** Cuts a picture at its neck. `head` is what `findHead` gives. */
function cut(canvas, head) {
  const { width: w, height: h } = canvas;
  const only = makeCanvas(w, h);
  const c = only.getContext("2d");
  for (const [y, from, to] of head.runs) c.fillRect(from, y, to - from, 1);
  c.globalCompositeOperation = "source-in";
  c.drawImage(canvas, 0, 0);
  const body = makeCanvas(w, h);
  const b = body.getContext("2d");
  b.drawImage(canvas, 0, 0);
  // A little more than the head, or its soft edge would stay behind as a ring.
  for (const [y, from, to] of head.runs) if (y < head.neck - UNDER * h) b.clearRect(from - 2, y - 2, to - from + 4, 4);
  return { head: withRim(only), body: withRim(body), cutAt: head };
}

/**
 * Everything that is drawn of a figure, made once; its back and its open
 * mouths only when they are seen.
 * @param {{ front: HTMLCanvasElement, back?: HTMLCanvasElement | null,
 *   mouths?: HTMLCanvasElement[], neckAt?: number | null, isCard?: boolean }} what
 *   `mouths`: the same picture with the mouth half open and open. `neckAt`: a
 *   part of the height. `isCard`: a photo with its background, not cut apart
 */
export function prepare({ front, back = null, mouths = [], neckAt = null, isCard = false }) {
  const { width, height } = front;
  if (isCard) return { width, height, isCard, front: late(() => ({ whole: withRim(front) })), back: late(() => ({ whole: withRim(front) })), mouths: [] };
  const pixels = pixelsOf(front);
  const found = findHead(pixels);
  const middle = (found.left + found.right) / 2;
  const head = neckAt === null ? found : headAt(pixels, neckAt * height, middle);
  const fromBehind = () => {
    if (back) return cut(back, findHead(pixelsOf(back)));
    const made = makeCanvas(width, height);
    const m = made.getContext("2d");
    m.translate(width, 0);
    m.scale(-1, 1);
    m.drawImage(canvasOf(backOf(pixels)), 0, 0);
    const flip = ([y, from, to]) => [y, width - to, width - from];
    return cut(made, { ...head, left: width - head.right, right: width - head.left, runs: head.runs.map(flip) });
  };
  return {
    width,
    height,
    isCard,
    found,
    head,
    front: late(() => cut(front, head)),
    back: late(fromBehind),
    mouths: mouths.map((m) => late(() => cut(m, head))),
  };
}

/** A round person of paper with a letter: whoever has no picture yet. */
export function paintStandIn(letter, colour) {
  const canvas = makeCanvas(400, 800);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  c.fillStyle = colour;
  c.strokeStyle = "#232838";
  c.lineWidth = 6;
  c.beginPath();
  c.moveTo(168, 250);
  c.lineTo(168, 300);
  c.bezierCurveTo(60, 310, 50, 480, 58, 780);
  c.quadraticCurveTo(200, 800, 342, 780);
  c.bezierCurveTo(350, 480, 340, 310, 232, 300);
  c.lineTo(232, 250);
  c.fill();
  c.stroke();
  c.beginPath();
  c.ellipse(200, 150, 110, 128, 0, 0, 7);
  c.fill();
  c.stroke();
  c.fillStyle = "#232838";
  c.font = "600 150px system-ui, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(letter, 200, 160);
  return canvas;
}

const mouthFor = (loud) => (loud < 0.18 ? -1 : loud < 0.6 ? 0 : 1);

/**
 * Draws one, its feet at the context's origin.
 * @param {{ px: number, loud?: number, talk?: "nod" | "open" | "drawn",
 *   nod?: number, sway?: number, yaw?: number }} pose `px` is its height.
 *   `nod` 0 to 1 bows the head. `yaw` in radians, 0 looks at the viewer
 */
export function drawFigure(c, drawing, { px, loud = 0, talk = "nod", nod = 0, sway = 0, yaw = 0 }) {
  const { width: w, height: h } = drawing;
  const isAway = Math.cos(yaw) < -0.1;
  const aside = Math.sin(yaw);
  const speaks = talk === "drawn" && !isAway && drawing.mouths[mouthFor(loud)];
  const side = (speaks || (isAway ? drawing.back : drawing.front))();
  const k = px / h;
  c.save();
  // It never turns into a thin card: it gets narrower and leans to where it
  // looks. Seen from behind that is the other side.
  c.transform(k * (1 - 0.3 * Math.abs(aside)), 0, 0.05 * aside * k, k, 0, 0);
  if (drawing.isCard) {
    c.rotate(0.02 * Math.sin(sway * 2) + 0.05 * nod);
    c.scale(1 - 0.02 * loud, 1 + 0.05 * loud);
    const { front, pad } = side.whole;
    c.drawImage(front, -w / 2 - pad, -h - pad);
    c.restore();
    return;
  }
  const { cutAt } = side;
  const how = TALK[talk] ?? { tilt: 0.02, body: 0.004 };
  const tall = 1 + how.body * loud;
  const neck = { x: (cutAt.left + cutAt.right) / 2, y: cutAt.neck };
  // The paper edges first, or the head's would run across the neck.
  for (const isRim of [true, false]) {
    const layer = ({ front, inner, pad }) => (isRim ? { image: front, pad } : { image: inner, pad: 0 });
    const body = layer(side.body);
    c.save();
    c.scale(1, tall);
    c.drawImage(body.image, -w / 2 - body.pad, -h - body.pad);
    c.restore();
    c.save();
    c.translate(neck.x - w / 2, -(h - neck.y) * tall);
    c.rotate(how.tilt * loud * Math.sin(sway * 5) + 0.02 * Math.sin(sway));
    c.scale(1, (1 - 0.12 * nod) * (1 + (how.stretch ?? 0) * loud));
    c.translate(0, 0.015 * h * nod);
    const head = layer(side.head);
    if (talk === "open" && !isAway) openHead(c, head, { cutAt, neck, loud, fill: isRim ? PAPER : INSIDE, reach: isRim ? head.pad : -0.004 * h });
    else c.drawImage(head.image, -neck.x - head.pad, -neck.y - head.pad);
    c.restore();
  }
  c.restore();
}

/** The part above the lips goes up like a lid, a little more on one side. */
function openHead(c, { image, pad }, { cutAt, neck, loud, fill, reach }) {
  const row = cutAt.mouth + pad;
  const lift = TALK.open.lift * (cutAt.neck - cutAt.crown) * loud;
  const hinge = -TALK.open.hinge * loud;
  const [, from, to] = cutAt.runs.filter(([y]) => y === cutAt.mouth).sort((a, b) => b[2] - b[1] - (a[2] - a[1]))[0] ?? [0, cutAt.left, cutAt.right];
  const [l, r] = [from - neck.x - reach, to - neck.x + reach];
  const y = cutAt.mouth - neck.y;
  if (lift > 0.5) {
    const rise = (x) => y - lift + Math.tan(hinge) * (x - (l + r) / 2);
    c.beginPath();
    c.moveTo(l, y + 2);
    c.lineTo(l, rise(l) - 2);
    c.lineTo(r, rise(r) - 2);
    c.lineTo(r, y + 2);
    c.fillStyle = fill;
    c.fill();
  }
  c.drawImage(image, 0, row, image.width, image.height - row, -neck.x - pad, y, image.width, image.height - row);
  c.translate((l + r) / 2, y - lift);
  c.rotate(hinge);
  c.drawImage(image, 0, 0, image.width, row, -neck.x - pad - (l + r) / 2, -row, image.width, row);
}

/** The head alone, filling a square of `size`, for a small round picture. */
export function drawHead(c, drawing, size) {
  const { width: w, height: h, isCard, head } = drawing;
  const side = drawing.front();
  const top = isCard ? 0 : head.crown;
  const high = isCard ? Math.min(w, h) : (head.neck - head.crown) * 1.12;
  const xs = isCard ? [0, w] : [Math.min(...head.runs.map((r) => r[1])), Math.max(...head.runs.map((r) => r[2]))];
  const edge = Math.min(Math.max(high, Math.min(xs[1] - xs[0], high * 1.5)), h);
  const { front, pad } = side.whole ?? side.head;
  const k = (size * 0.92) / edge;
  c.save();
  c.translate(size / 2 - ((xs[0] + xs[1]) / 2 + pad) * k, size * 0.05 + Math.max(0, (edge - high) / 2) * k - (top + pad) * k);
  c.scale(k, k);
  if (!isCard) c.drawImage(side.body.front, 0, 0);
  c.drawImage(front, 0, 0);
  c.restore();
}
