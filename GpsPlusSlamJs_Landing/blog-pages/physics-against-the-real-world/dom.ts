// Small helpers for the elements of the page.

/** The element a scene cannot work without; its absence is a mistake here. */
export function part<T extends Element>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) {
    throw new Error(`The page has no "${selector}"`);
  }
  return found;
}

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("No 2D canvas");
  }
  return ctx;
}

/** Keys pressed together with a modifier belong to the browser. */
export const isPlain = (e: KeyboardEvent): boolean =>
  !(e.altKey || e.ctrlKey || e.metaKey);

/** Taps on a canvas, without getting in the way of scrolling. */
export function onTap(canvas: HTMLCanvasElement, act: () => void): void {
  canvas.addEventListener("click", act);
  canvas.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && isPlain(e)) {
      e.preventDefault();
      act();
    }
  });
}

/**
 * A drag with the first finger or the main mouse button; `move` gets the way in
 * pixels sideways since its start.
 */
export function onDrag(
  canvas: HTMLCanvasElement,
  start: () => void,
  move: (dx: number) => void,
): void {
  let grab: { id: number; x: number } | null = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || grab) {
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    grab = { id: e.pointerId, x: e.clientX };
    start();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (grab?.id === e.pointerId) {
      move(e.clientX - grab.x);
    }
  });
  const end = (e: PointerEvent): void => {
    if (grab?.id === e.pointerId) {
      grab = null;
    }
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
}

/** Puts every word of a heading into a span of its own and returns the spans. */
export function splitWords(heading: HTMLElement): HTMLElement[] {
  const words = heading.textContent.split(/\s+/).filter(Boolean);
  const spans = words.map((word) => {
    const span = document.createElement("span");
    span.textContent = word;
    return span;
  });
  heading.replaceChildren(...spans.flatMap((span) => [span, " "]));
  return spans;
}
