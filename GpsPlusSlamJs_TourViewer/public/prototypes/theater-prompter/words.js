// What the page says about its choices, in one place, and small DOM helpers.
import { FIGURES } from "./play.js";

export const $ = (selector) => document.querySelector(selector);

/** An element with these properties and children. */
export function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null));
  return node;
}

export const WAY_WORDS = {
  waits: { name: "Waits for you", about: "The microphone hears you. The line ends when you have said it.", hint: "Say it. The text waits." },
  pace: { name: "Fixed pace", about: "The text runs. You follow it.", hint: "Follow the text" },
  tap: { name: "Tap", about: "You tap when you have said the line.", hint: "Tap when you have said it" },
};
export const PLACE_WORDS = {
  top: { name: "At the top", about: "Near the camera, so that you look up at the room." },
  low: { name: "Low", about: "Just above the button, near your thumb." },
};

export const nameOf = (who) => FIGURES[who]?.name ?? "A player";
export const pictureOf = (who) => `pictures/${who}.webp`;

/** Colours an element, and all in it, for a figure. */
export const colourFor = (node, who) => node.style.setProperty("--colour", FIGURES[who]?.colour ?? "#b9bdca");

export const seconds = (s) => `${s.toFixed(1)} s`;

const COUNTED = ["no", "one", "two", "three", "four", "five", "six"];
export const counted = (n, what) => `${COUNTED[n] ?? n} ${what}${n === 1 ? "" : "s"}`;
export const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** Radio buttons in `box`: `options` are `{ value, name, about, why? }`; one
 *  with a `why` cannot be chosen, and says so. */
export function radios(box, group, options, chosen, onChoose) {
  const legend = box.querySelector("legend");
  box.replaceChildren(
    legend,
    ...options.map(({ value, name, about, why }) => {
      const input = make("input", { type: "radio", name: group, value, checked: value === chosen, disabled: Boolean(why) });
      input.addEventListener("change", () => onChoose(value));
      return make("label", { className: "option" }, input, make("span", {}, name, make("small", { textContent: why ?? about })));
    }),
  );
}

/** Large cards, one of which is chosen; arrows move among them as the role
 *  promises. `options` are `{ value, name, about, who?, why? }`. */
export function cards(box, options, chosen, onChoose) {
  const nodes = options.map(({ value, name, about, who, why }) => {
    const card = make(
      "button",
      { type: "button", className: "choice" },
      who ? make("img", { src: pictureOf(who), alt: "" }) : null,
      make("span", {}, make("b", { textContent: name }), make("small", { textContent: why ?? about })),
    );
    card.setAttribute("role", "radio");
    card.setAttribute("aria-checked", String(value === chosen));
    card.tabIndex = value === chosen ? 0 : -1;
    if (why) card.setAttribute("aria-disabled", "true");
    if (who) colourFor(card, who);
    card.addEventListener("click", () => !why && onChoose(value));
    card.addEventListener("keydown", (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const free = options.filter((o) => !o.why);
      const at = free.findIndex((o) => o.value === value);
      onChoose(free[(at + step + free.length) % free.length].value);
      box.querySelector('[aria-checked="true"]').focus();
    });
    return card;
  });
  box.replaceChildren(...nodes);
}
