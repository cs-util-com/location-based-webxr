/**
 * Keeps labels on the screen from covering each other and the crosshair.
 *
 * @see label-layout.ts.md
 */

/** A label in CSS pixels: the middle of its lower edge, y down. */
export interface LabelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface PlacedLabel {
  /** By how many of its own heights the label moves up. */
  readonly shift: number;
  /** There is no room: hidden rather than unreadable. */
  readonly isHidden: boolean;
  /** It is in the way of the crosshair. */
  readonly isFaded: boolean;
}

/** Further up a label no longer looks as if it belonged to its line. */
const MOST_SHIFTS = 2;

/**
 * Places the labels in their order: an earlier one never gives way. Null
 * stands for a label that is not on the screen, and gets null.
 */
export function layoutLabels(
  labels: ReadonlyArray<LabelBox | null>,
  crosshair: { readonly x: number; readonly y: number } | null
): Array<PlacedLabel | null> {
  const taken: LabelBox[] = [];
  return labels.map((label) => {
    if (!label) return null;
    for (let shift = 0; shift <= MOST_SHIFTS; shift++) {
      const box = { ...label, y: label.y - shift * label.height };
      if (taken.some((other) => overlap(box, other))) continue;
      taken.push(box);
      return { shift, isHidden: false, isFaded: isOver(box, crosshair) };
    }
    return { shift: 0, isHidden: true, isFaded: false };
  });
}

const overlap = (a: LabelBox, b: LabelBox): boolean =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
  a.y - a.height < b.y &&
  b.y - b.height < a.y;

/** The crosshair is 52 px wide; its middle is what must stay free. */
const FREE_PX = 14;

const isOver = (
  box: LabelBox,
  at: { readonly x: number; readonly y: number } | null
): boolean =>
  at !== null &&
  Math.abs(box.x - at.x) < box.width / 2 + FREE_PX &&
  at.y > box.y - box.height - FREE_PX &&
  at.y < box.y + FREE_PX;
