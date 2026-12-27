/**
 * The bubble that grows out of the play head: the few things to do with the
 * pin of the figure at hand. It draws what it is given and decides nothing.
 *
 * Sidecar: `pin-bubble.ts.md`.
 */

import { called } from "./actor-words";
import type { Knob } from "./pin-edit";
import type { PinEditor } from "./pin-editor";
import type { BubbleView } from "./pin-view";

export type BubbleAsks = Pick<
  PinEditor,
  | "pinHere"
  | "ask"
  | "lookAt"
  | "remove"
  | "knob"
  | "tilt"
  | "tilted"
  | "cancel"
>;

interface Bubble {
  /** `null` hides it. What is the same as before is not made anew. */
  render(view: BubbleView | null): void;
  /** Every frame while it is seen: above `headX`, px from the left edge of
   *  the page. */
  place(headX: number): void;
}

/** From the edge of the page, px. */
const EDGE_PX = 8;
/** The tail leaves the round corners alone, px. */
const CORNER_PX = 18;
/** How far the knob goes from the middle, part of the pad. */
const REACH = 0.38;

const PATHS = {
  look: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  tilt: '<circle cx="12" cy="10" r="6"/><path d="M4 18c2 3 14 3 16 0M4 18l1 3M20 18l-1 3"/>',
  remove: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
} as const;

interface Chip {
  readonly icon?: keyof typeof PATHS;
  /** Left out where it cannot be on. */
  readonly isOn?: boolean;
  /** The one that is most likely meant. */
  readonly isMain?: boolean;
}

function chip(
  text: string,
  run: () => void,
  { icon, isOn, isMain = false }: Chip = {},
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.className = "btn btn--prose";
  button.classList.toggle("btn--accent", isMain);
  if (isOn !== undefined) button.setAttribute("aria-pressed", String(isOn));
  if (icon !== undefined) {
    const svg = `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[icon]}</svg>`;
    button.insertAdjacentHTML("afterbegin", svg);
  }
  button.addEventListener("click", run);
  return button;
}

function words(text: string): HTMLElement {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}

interface Pad {
  readonly box: HTMLElement;
  /** Puts the knob where the head is, unless a finger has it. */
  readonly follow: () => void;
}

/** Where the knob is, there the head tilts. */
function padOf(asks: BubbleAsks): Pad {
  const pad = document.createElement("div");
  pad.className = "pad";
  pad.setAttribute("role", "img");
  pad.setAttribute("aria-label", "Drag to tilt the head");
  const knob = document.createElement("i");
  pad.append(knob);
  function show({ x, y }: Knob): void {
    knob.style.left = `${50 + 100 * REACH * x}%`;
    knob.style.top = `${50 + 100 * REACH * y}%`;
  }
  let isHeld = false;
  /** The person may have walked around the figure. */
  function follow(): void {
    if (!isHeld) show(asks.knob());
  }
  follow();
  function move(e: PointerEvent): void {
    if (!isHeld) return;
    const { left, top, width, height } = pad.getBoundingClientRect();
    const x = ((e.clientX - left) / width - 0.5) / REACH;
    const y = ((e.clientY - top) / height - 0.5) / REACH;
    const out = Math.max(1, Math.hypot(x, y));
    const to = { x: x / out, y: y / out };
    show(to);
    asks.tilt(to);
  }
  pad.addEventListener("pointerdown", (e) => {
    isHeld = true;
    pad.setPointerCapture(e.pointerId);
    move(e);
  });
  pad.addEventListener("pointermove", move);
  pad.addEventListener("pointerup", () => {
    if (isHeld) asks.tilted();
    isHeld = false;
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    pad.addEventListener(type, () => {
      if (!isHeld) return;
      isHeld = false;
      asks.cancel();
      follow();
    });
  }
  return { box: pad, follow };
}

function partsOf(
  view: BubbleView,
  asks: BubbleAsks,
  pad: Pad | null,
): HTMLElement[] {
  const close = () => asks.ask(null);
  switch (view.is) {
    case "free":
      return [chip("Pin here", () => asks.pinHere(), { icon: "add" })];
    case "tilt":
      return [
        words("Drag the knob. The head follows."),
        ...(pad === null ? [] : [pad.box]),
        chip("Done", close, { isMain: true }),
      ];
    case "look":
      return [
        words(`Tap who ${called(view.name)} should look at.`),
        ...view.others.map(({ actorId, name }) =>
          chip(name, () => asks.lookAt(actorId), {
            icon: "look",
            isMain: true,
          }),
        ),
        chip("Cancel", close),
      ];
    case "pin": {
      const { looksAt, canLook, isTilted } = view;
      const look =
        looksAt === null
          ? chip("Look at", () => asks.ask("look"), {
              ...{ icon: "look", isOn: false },
            })
          : chip(`At ${looksAt}`, () => asks.lookAt(null), {
              ...{ icon: "look", isOn: true },
            });
      return [
        ...(canLook ? [look] : []),
        chip("Tilt head", () => asks.ask("tilt"), {
          ...{ icon: "tilt", isOn: isTilted },
        }),
        chip("Remove", () => asks.remove(), { icon: "remove" }),
      ];
    }
  }
}

const clamp = (v: number, least: number, most: number): number =>
  Math.max(least, Math.min(most, v));

export function createBubble(root: HTMLElement, asks: BubbleAsks): Bubble {
  let drawn = "";
  let pad: Pad | null = null;
  return {
    render(view) {
      root.hidden = view === null;
      const key = JSON.stringify(view);
      if (key === drawn) return;
      drawn = key;
      root.dataset["is"] = view?.is ?? "";
      pad = view?.is === "tilt" ? padOf(asks) : null;
      root.replaceChildren(...(view === null ? [] : partsOf(view, asks, pad)));
    },
    place(headX) {
      pad?.follow();
      const { offsetWidth: wide, ownerDocument } = root;
      const page = ownerDocument.documentElement.clientWidth;
      const left = clamp(headX - wide / 2, EDGE_PX, page - EDGE_PX - wide);
      const tail = clamp(headX - left, CORNER_PX, wide - CORNER_PX);
      root.style.left = `${left}px`;
      root.style.setProperty("--tail", `${tail}px`);
    },
  };
}
