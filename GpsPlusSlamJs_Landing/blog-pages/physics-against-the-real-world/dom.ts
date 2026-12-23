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

/** Scrolling that starts on a slider must not move the slider. */
export function keepWhileScrolling(slider: HTMLInputElement): void {
  let before = slider.value;
  slider.addEventListener("pointerdown", () => (before = slider.value));
  slider.addEventListener("pointercancel", () => {
    if (slider.value !== before) {
      slider.value = before;
      slider.dispatchEvent(new Event("input"));
    }
  });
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
