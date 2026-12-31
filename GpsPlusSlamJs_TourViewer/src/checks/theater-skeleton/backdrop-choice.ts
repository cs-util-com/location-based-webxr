/**
 * "Seen on": what stands behind a drawing, to look for a rim around it where
 * visitors will see it.
 *
 * Sidecar: `backdrop-choice.ts.md`.
 */

import { BACKDROPS, type BackdropId } from "../../characters/maker-preview";

/** `split`: half dark and half light. */
export type Ground = BackdropId | "split";

const GROUNDS: readonly {
  readonly id: Ground;
  readonly label: string;
  readonly css: string;
}[] = [
  {
    id: "split",
    label: "Dark and light",
    css: "linear-gradient(90deg, #1b2030 50%, #f6f9fc 50%)",
  },
  ...BACKDROPS,
];

/** Appends the choice to `box`. Gives what marks the chosen one. */
export function createBackdropChoice(
  box: HTMLElement,
  chosen: (ground: Ground) => void,
): (ground: Ground) => void {
  const doc = box.ownerDocument;
  const group = doc.createElement("fieldset");
  group.className = "grounds";
  const legend = doc.createElement("legend");
  legend.textContent = "Seen on";
  const all = GROUNDS.map(({ id, label, css }) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.style.background = css;
    button.addEventListener("click", () => chosen(id));
    return { id, button };
  });
  group.append(legend, ...all.map(({ button }) => button));
  box.append(group);
  return (ground) => {
    for (const { id, button } of all) {
      button.setAttribute("aria-pressed", String(id === ground));
    }
  };
}
