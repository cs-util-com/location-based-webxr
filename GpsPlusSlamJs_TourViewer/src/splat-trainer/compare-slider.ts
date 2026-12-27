/**
 * Two pictures of the same view over each other, with a line between them to
 * push: left of it the first, right of it the second. A finger or a mouse
 * drags it, the arrow keys, Home and End move it. It draws no picture itself;
 * the page paints the two canvases.
 *
 * @see compare-slider.ts.md
 */

/** How far an arrow key moves the line, percent of the width. */
const KEY_STEP = 5;
/** A label fades when the line comes this close to its side, percent. */
const LABEL_ROOM = 24;

const KNOB =
  '<span class="compare-rule"><span class="compare-knob"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/></svg></span></span>';

/** The slider's markup; `first` and `second` are fixed words of the page. */
export const compareSliderHtml = (first: string, second: string): string => `
  <div class="compare" tabindex="0" role="slider" aria-label="Move to compare the two pictures" aria-valuemin="0" aria-valuemax="100">
    <canvas data-side="first" width="1200" height="800"></canvas>
    <canvas data-side="second" width="1200" height="800"></canvas>
    <span class="compare-tag" data-side="first">${first}</span>
    <span class="compare-tag" data-side="second">${second}</span>${KNOB}
  </div>`;

/** Lets the line of `slider` (made by {@link compareSliderHtml}) be moved.
 *  Its listeners go with the element. */
export function wireCompareSlider(slider: HTMLElement): void {
  const tag = (side: string): HTMLElement | null =>
    slider.querySelector(`.compare-tag[data-side="${side}"]`);
  let at = 50;
  const set = (to: number): void => {
    if (!Number.isFinite(to)) return;
    at = Math.min(100, Math.max(0, to));
    slider.style.setProperty("--at", `${String(at)}%`);
    slider.setAttribute("aria-valuenow", String(Math.round(at)));
    tag("first")?.toggleAttribute("data-faded", at < LABEL_ROOM);
    tag("second")?.toggleAttribute("data-faded", at > 100 - LABEL_ROOM);
  };
  const follow = (e: PointerEvent): void => {
    const box = slider.getBoundingClientRect();
    set(((e.clientX - box.left) / box.width) * 100);
  };
  slider.addEventListener("pointerdown", (e) => {
    slider.setPointerCapture(e.pointerId);
    follow(e);
  });
  slider.addEventListener("pointermove", (e) => {
    if (slider.hasPointerCapture(e.pointerId)) follow(e);
  });
  slider.addEventListener("keydown", (e) => {
    const to: Readonly<Record<string, number>> = {
      ArrowLeft: at - KEY_STEP,
      ArrowRight: at + KEY_STEP,
      Home: 0,
      End: 100,
    };
    const next = to[e.key];
    if (next === undefined) return;
    e.preventDefault();
    set(next);
  });
  set(at);
}
