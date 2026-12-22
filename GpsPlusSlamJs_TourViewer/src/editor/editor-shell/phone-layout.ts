/**
 * When the editor treats its window as a phone's: the width at which an
 * element's details need no room of their own, and the sizes at which a
 * story's step cards go into their step rather than open in place.
 *
 * @see phone-layout.ts.md
 */

/** At this width and under, a window is a phone's held upright. The same
 *  number stands in the `width <= 700px` rules of `editor-shell.css` and in
 *  `dock-save.ts`'s form factors. */
export const PHONE_WIDTH_PX = 700;

export function phoneWidth(widthPx: number): boolean {
  return widthPx <= PHONE_WIDTH_PX;
}

/** At this height and under, a story's cards drill in whatever the
 *  width: a phone on its side (a desktop window that short too). */
export const CARDS_DRILL_SHORT_PX = 500;

/** Whether a story's step cards go into their step on a press (a phone,
 *  either way round) rather than open in place (a desktop). */
export function cardsDrill(widthPx: number, heightPx: number): boolean {
  return phoneWidth(widthPx) || heightPx <= CARDS_DRILL_SHORT_PX;
}

/**
 * The page's height as `cardsDrill` reads it, blind to a keyboard: the
 * tallest height seen at the current width. A keyboard that resizes the
 * page shrinks only its height, so a card open with its field focused
 * stays open; turning a phone changes the width, which starts over. A
 * height that is not a finite number is ignored. A desktop window made
 * shorter at the same width is therefore read at its tallest until its
 * width changes too.
 */
export function steadyHeight(): (widthPx: number, heightPx: number) => number {
  let width = Number.NaN;
  let tallest = 0;
  return (widthPx, heightPx) => {
    if (!Number.isFinite(heightPx)) return tallest;
    if (widthPx !== width) {
      width = widthPx;
      tallest = heightPx;
    } else {
      tallest = Math.max(tallest, heightPx);
    }
    return tallest;
  };
}
