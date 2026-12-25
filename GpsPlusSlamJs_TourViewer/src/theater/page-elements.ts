/**
 * Puts what a view says into the elements of the page, and nothing where it
 * stands there already: a button that is made anew under a finger loses the
 * tap, and words that are written again are read out again.
 *
 * Sidecar: `page-elements.ts.md`.
 */

import type { StartButton } from "./page-button";

export function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** The same; without a text there is no element. */
export function setLine(element: HTMLElement, text: string): void {
  setText(element, text);
  element.hidden = text === "";
}

export function setButton(
  button: HTMLButtonElement,
  { label, isBusy, isDisabled }: StartButton,
): void {
  setText(button, label);
  button.disabled = isDisabled;
  button.setAttribute("aria-busy", String(isBusy));
}

/** The same; `null`: there is no such button now. */
export function setOffer(
  button: HTMLButtonElement,
  offer: StartButton | null,
): void {
  button.hidden = offer === null;
  if (offer !== null) setButton(button, offer);
}

/** Runs `draw` with a value only when it is another one than the last. */
export function whenChanged<T>(draw: (value: T) => void): (value: T) => void {
  let last: string | undefined;
  return (value) => {
    const key = JSON.stringify(value);
    if (key === last) return;
    last = key;
    draw(value);
  };
}

/** The element in `root` that `selector` names. Throws when there is none. */
export function elementIn<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  if (element === null) throw new Error(`the page has no ${selector}`);
  return element;
}
