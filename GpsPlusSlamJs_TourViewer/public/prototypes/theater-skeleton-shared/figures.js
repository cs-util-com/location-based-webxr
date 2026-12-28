// The figures a page can show: the built-in ones, the characters the maker
// saved on this device, a picture file, and shapes drawn in code.
import { OUTLINES, paintOutline } from "../theater-new-play/outlines.js";
import { groundOf, spread } from "./ground.js";
import { characterOf, createSavedCharacters, planSheet } from "./real/theater.js";

export const BUILT_IN = [
  { id: "king", name: "King" },
  { id: "jester", name: "Jester" },
  { id: "squirrel", name: "Squirrel" },
];
const PERSON_M = 1.7;
const MOUTHS = ["idle", "talk-a", "talk-b"];
/** Larger than this no phone shows it. */
const LONGEST_PX = 1100;
/** A sheet is this much wider than high, and holds so many pictures. */
const SHEET = { wider: 1.15, cells: 4 };

export function canvasOf(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}
export const penOf = (canvas) => canvas.getContext("2d", { willReadFrequently: true });
export const pixelsOf = (canvas) => penOf(canvas).getImageData(0, 0, canvas.width, canvas.height);

/** The pictures of a sheet, each with all that hangs together with its own
 *  figure: a torch may reach over into the next quarter. */
function quartersOf(canvas) {
  const pixels = pixelsOf(canvas);
  const { width, height } = canvas;
  const ground = groundOf(pixels, 480);
  const { w, h, solid } = ground;
  const cell = w / SHEET.cells;
  const owner = new Int8Array(w * h).fill(-1);
  const areas = [0, 0, 0, 0];
  for (let i = 0; i < w * h; i++) {
    if (!solid[i] || owner[i] >= 0) continue;
    const { far } = spread(ground, [i], (k) => solid[k] === 1 && owner[k] < 0);
    const piece = [];
    far.forEach((d, k) => d < Infinity && piece.push(k));
    const mid = piece.reduce((sum, k) => sum + (k % w), 0) / piece.length;
    const own = Math.min(SHEET.cells - 1, Math.floor(mid / cell));
    areas[own] += piece.length;
    for (const k of piece) owner[k] = own;
  }
  if (Math.min(...areas) < 0.3 * Math.max(...areas)) return null;
  // A soft edge belongs to the piece next to it.
  const { from } = spread(ground, [...owner.keys()].filter((i) => owner[i] >= 0), () => true);
  const margin = Math.round(width / SHEET.cells / 5);
  return MOUTHS.map((_, n) => {
    const left = Math.round((n * width) / SHEET.cells) - margin;
    const part = canvasOf(width / SHEET.cells + 2 * margin, height);
    const pen = penOf(part);
    pen.drawImage(canvas, -left, 0);
    const own = pixelsOf(part);
    for (let y = 0; y < part.height; y++) {
      const row = Math.min(h - 1, Math.floor((y * h) / height)) * w;
      for (let x = 0; x < part.width; x++) {
        const at = Math.floor(((x + left) * w) / width);
        if (at < 0 || at >= w || owner[from[row + at]] !== n) own.data[(y * part.width + x) * 4 + 3] = 0;
      }
    }
    pen.putImageData(own, 0, 0);
    return part;
  });
}

/** Moves the later pictures to where the first one stands: an image AI puts
 *  them a few pixels off, and a mouth that opens would shake the figure. */
function inPlace(pictures) {
  const [first, ...rest] = pictures;
  const small = pictures.map((p) => groundOf(pixelsOf(p), 240));
  const { w, h, solid } = small[0];
  const px = first.height / h;
  return [
    first,
    ...rest.map((picture, n) => {
      const other = small[n + 1].solid;
      const differs = (dx, dy) => {
        let count = 0;
        // Legs and trunk only: a mouth, a hand or a flame may differ.
        for (let y = Math.round(h * 0.5); y < h; y++) {
          for (let x = 0; x < w; x++) {
            const [ox, oy] = [x - dx, y - dy];
            const b = ox >= 0 && oy >= 0 && ox < w && oy < h ? other[oy * w + ox] : 0;
            count += solid[y * w + x] === b ? 0 : 1;
          }
        }
        return count;
      };
      let best = [0, 0];
      let least = Infinity;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -16; dx <= 16; dx++) {
          const count = differs(dx, dy);
          if (count < least) [best, least] = [[dx, dy], count];
        }
      }
      const moved = canvasOf(first.width, first.height);
      penOf(moved).drawImage(picture, best[0] * px, best[1] * px);
      return moved;
    }),
  ];
}

/** `pictures` cut to one box around the figure, with its head found. */
function figureFrom(pictures, about) {
  const plan = planSheet(pictures.map(pixelsOf));
  if (!plan) throw new Error("Nobody is in this picture.");
  const { x, y, w, h } = plan.box;
  const k = Math.min(1, LONGEST_PX / h);
  const cut = Object.fromEntries(
    pictures.map((picture, n) => {
      const canvas = canvasOf(w * k, h * k);
      penOf(canvas).drawImage(picture, x, y, w, h, 0, 0, canvas.width, canvas.height);
      return [MOUTHS[n], canvas];
    }),
  );
  return { ...about, pictures: cut, layout: plan.layout, neckSeen: plan.sure, ...plan.size };
}

/** The same figure from smaller pictures: quick to build again and again. */
export function smaller(look, px) {
  const pictures = Object.fromEntries(
    Object.entries(look.pictures).map(([name, picture]) => {
      const canvas = canvasOf((picture.width * px) / picture.height, px);
      penOf(canvas).drawImage(picture, 0, 0, canvas.width, canvas.height);
      return [name, canvas];
    }),
  );
  return { ...look, pictures };
}

/** A built-in one. */
export function builtIn(id) {
  const { size, paint } = characterOf(`builtin:${id}`);
  const { pictures, layout } = paint();
  return { key: `builtin:${id}`, name: BUILT_IN.find((b) => b.id === id).name, pictures, layout, neckSeen: "neck", ...size };
}

/** A picture with clear ground: one figure, or a sheet of four beside each
 *  other. Rejects with words to show when nobody is in it. */
export async function fromFile(file, { name = "Your picture", key } = {}) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This file is no picture.");
  }
  const canvas = canvasOf(bitmap.width, bitmap.height);
  penOf(canvas).drawImage(bitmap, 0, 0);
  bitmap.close();
  const four = canvas.width > SHEET.wider * canvas.height ? quartersOf(canvas) : null;
  return figureFrom(four ? inPlace(four) : [canvas], { key: key ?? `file:${file.name ?? ""}:${file.size}`, name });
}

/** One of the shapes drawn in code, such as `plain` or `arms-up`. */
export function drawn(id) {
  const shape = OUTLINES.find((o) => o.id === id);
  const canvas = canvasOf(400, 800);
  paintOutline(penOf(canvas), shape);
  return figureFrom([canvas], { key: `drawn:${id}`, name: shape.name, sizeM: PERSON_M });
}

const library = () => createSavedCharacters();
/** The characters saved on this device, newest first: `{ id, name }`. Rejects
 *  with words to show when this browser keeps none. */
export const listSaved = () => library().list();
export const fromSaved = async ({ id, name }) => fromFile(await library().framesOf(id), { name, key: `saved:${id}` });
