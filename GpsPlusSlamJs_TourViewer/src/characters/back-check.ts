/**
 * Whether the drawing from behind is one of the figure seen from the front
 * with its hands swapped. From behind the outline is the other way round; an
 * image AI that forgets it leaves the held item on the side where it is seen
 * from the front.
 *
 * @see back-check.ts.md
 */

import { scaledImage, type RgbaImage } from "./rgba-image.js";

const SOLID = 128;
/** Compared at this share of the frames' size, for speed. */
const SMALL = 0.125;
/** The middles of the two drawings may differ by so many of those pixels. */
const SHIFT = 4;
/** An outline that covers more than this of its own mirror image tells no
 *  side from the other. */
const EVEN = 0.92;
/** So much better the outline that is not mirrored has to fit. */
const CLEARLY = 0.05;

/** Solid pixels, row by row. */
interface Outline {
  readonly on: Uint8Array;
  readonly width: number;
}

function outlineIn(frame: RgbaImage): Outline {
  const { data, width } = scaledImage(frame, SMALL);
  const on = Uint8Array.from({ length: data.length / 4 }, (_, i) =>
    data[i * 4 + 3]! >= SOLID ? 1 : 0,
  );
  return { on, width };
}

const mirrored = ({ on, width }: Outline): Outline => ({
  on: on.map((_, i) => on[i - (i % width) + width - 1 - (i % width)]!),
  width,
});

/** What both cover, as a share of what either does, where they fit best. */
function fit(a: Outline, b: Outline): number {
  const { width } = a;
  let best = 0;
  for (let shift = -SHIFT; shift <= SHIFT; shift++) {
    let [both, either] = [0, 0];
    for (let i = 0; i < a.on.length; i++) {
      const x = (i % width) + shift;
      const other = x >= 0 && x < width ? b.on[i + shift]! : 0;
      both += a.on[i]! & other;
      either += a.on[i]! | other;
    }
    best = Math.max(best, either === 0 ? 0 : both / either);
  }
  return best;
}

/** The outline of `back` is clearly rather that of `front` than its mirror
 *  image, for a figure that is lopsided. */
export function isBackTheWrongWay(front: RgbaImage, back: RgbaImage): boolean {
  const [seen, behind] = [outlineIn(front), outlineIn(back)];
  const turned = mirrored(seen);
  if (fit(seen, turned) > EVEN) {
    return false;
  }
  return fit(seen, behind) - fit(turned, behind) > CLEARLY;
}
