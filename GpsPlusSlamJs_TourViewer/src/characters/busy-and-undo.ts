/**
 * Two small UI pieces of the pages with characters: a button's in-progress
 * state for the time an async action takes, and an "Undo" offer that lapses.
 *
 * @see busy-and-undo.ts.md
 */

const busyCount = new WeakMap<HTMLButtonElement, number>();
const idleLabel = new WeakMap<HTMLButtonElement, string>();

/**
 * Runs `work` while `button` shows `label`, is disabled and `aria-busy`.
 * Runs can overlap on one button: the idle label is taken from the first
 * and the button comes back when the last has settled, success or failure. It
 * has the keyboard focus then as before, unless that went elsewhere: a
 * disabled button loses it.
 */
export async function busy<T>(
  button: HTMLButtonElement | null,
  label: string,
  work: () => Promise<T>,
): Promise<T> {
  const hadFocus = button !== null && document.activeElement === button;
  if (button) {
    const n = busyCount.get(button) ?? 0;
    if (n === 0) idleLabel.set(button, button.textContent ?? "");
    busyCount.set(button, n + 1);
    button.disabled = true;
    button.textContent = label;
    button.setAttribute("aria-busy", "true");
  }
  try {
    return await work();
  } finally {
    if (button) {
      const n = (busyCount.get(button) ?? 1) - 1;
      busyCount.set(button, n);
      if (n === 0) {
        button.disabled = false;
        button.textContent = idleLabel.get(button) ?? "";
        button.removeAttribute("aria-busy");
        const isLost = document.activeElement === document.body;
        if (hadFocus && isLost) button.focus({ preventScroll: true });
      }
    }
  }
}

const UNDO_LINGER_MS = 6000;

/** What to do with the offer that is in a box when another one takes its
 *  place. */
const lapse = new WeakMap<HTMLElement, () => void>();

/** Takes the offer in `box` away, as if its time was over. */
export function endOffer(box: HTMLElement): void {
  lapse.get(box)?.();
}

/**
 * Shows "`message` Undo" in `box` for a few seconds; pressing Undo runs `undo`
 * once and removes the offer. `gone` runs once when it can no longer be
 * pressed: after these seconds, or when a newer offer takes its place.
 */
export function offerUndo(
  box: HTMLElement,
  message: string,
  undo: () => void,
  gone: () => void = () => {},
): void {
  endOffer(box);
  box.replaceChildren();
  const offer = document.createElement("div");
  offer.className = "toast";
  offer.setAttribute("role", "status");
  const text = document.createElement("span");
  text.textContent = message;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Undo";
  const end = (then: () => void): void => {
    clearTimeout(timer);
    lapse.delete(box);
    offer.remove();
    then();
  };
  const timer = setTimeout(() => end(gone), UNDO_LINGER_MS);
  lapse.set(box, () => end(gone));
  button.addEventListener("click", () => end(undo));
  offer.append(text, button);
  box.append(offer);
}
