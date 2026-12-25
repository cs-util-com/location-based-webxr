// What both pages show in the same way, and the one place that draws a page.
import { CHARACTERS } from "./data.js";
import { castInWords, castOf, clock, dayAndTime, lengthOf, savedWords, titleOf, waitingWords } from "./words.js";
import { openOf } from "./shelf.js";

const PICTURES = new URL("pictures/", import.meta.url).href;

/** An element. A property that is a function hears the event of its name;
 *  `false` and `null` leave an attribute or a child out. */
export function h(tag, properties = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(properties)) {
    if (typeof value === "function") element.addEventListener(name, value);
    else if (value !== false && value !== null) element.setAttribute(name, value === true ? "" : value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== false && child !== ""));
  return element;
}

export const button = (label, click, look = "", more = {}) =>
  h("button", { type: "button", class: `btn btn--prose ${look}`, "data-key": label, click, ...more }, label);

const ICONS = {
  pencil: "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  next: "M9 5l7 7-7 7",
  close: "M6 6l12 12M18 6L6 18",
};
export function icon(name) {
  const box = h("span", { class: `icon ${name}`, "aria-hidden": "true" });
  box.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;
  return box;
}

// ---- a scene ----

const lane = (scene, who) => `--lane: var(--scenes-lane-${castOf(scene).indexOf(who) + 1})`;
const picture = (file, alt = "") => h("img", { src: `${PICTURES}${file}.webp`, alt, draggable: "false" });

/** Who plays, as they would stand in the room. */
export const stage = (scene) =>
  h(
    "div",
    { class: "stage", role: "img", "aria-label": castInWords(scene) },
    castOf(scene).map((who) =>
      h("span", { class: "figure", style: `${lane(scene, who)}; --part: ${CHARACTERS[who].part}` }, picture(who)),
    ),
  );

export const WELCOME = { takes: ["jester", "king", "squirrel"].map((who) => ({ who, startS: 0, lengthS: 1 })) };

export const heads = (scene) =>
  h(
    "span",
    { class: "heads", role: "img", "aria-label": castInWords(scene) },
    castOf(scene).map((who) => picture(`${who}-head`)),
  );

/** One lane per character with its takes. `isNamed`: with head and name. */
export function strip(scene, isNamed = false) {
  const whole = lengthOf(scene);
  const block = ({ startS, lengthS, isOpen }) =>
    h("i", { class: isOpen && "open", style: `left: ${(100 * startS) / whole}%; width: ${(100 * lengthS) / whole}%` });
  return h(
    "div",
    { class: `strip ${isNamed ? "named" : ""}`, "aria-hidden": !isNamed && "true" },
    castOf(scene).map((who) =>
      h(
        "div",
        { class: "lane", style: lane(scene, who) },
        isNamed && picture(`${who}-head`),
        isNamed && h("span", {}, CHARACTERS[who].name),
        h("div", { class: "track" }, scene.takes.filter((take) => take.who === who).map(block)),
      ),
    ),
  );
}

/** The open scene's name, which a tap changes, over day and time. */
export function heading(shelf, scene) {
  const { scenes, draft } = shelf.state;
  if (draft !== null) {
    const keep = (event) => {
      event.preventDefault();
      shelf.keepName();
    };
    const input = h("input", {
      ...{ "data-key": "name", "data-first": true, "aria-label": "Name of this scene", maxlength: "60", value: draft },
      ...{ enterkeyhint: "done", autocomplete: "off", placeholder: dayAndTime(scene.at) },
      input: (event) => shelf.write(event.target.value),
      keydown: (event) => event.key === "Escape" && shelf.dropName(),
    });
    return h("form", { class: "naming", submit: keep }, input, h("button", { class: "btn btn--prose" }, "Done"));
  }
  const title = titleOf(scenes, scene);
  const length = lengthOf(scene);
  const facts = [scene.name && dayAndTime(scene.at), length > 0 && clock(length)].filter(Boolean).join(" · ");
  if (scene.isElsewhere) return h("div", { class: "heading" }, h("h2", {}, title), h("p", { class: "dim" }, facts));
  const rename = { type: "button", "data-key": "rename", click: shelf.startNaming };
  if (scene.name) {
    const label = { "aria-label": `${title}. Change the name` };
    const name = h("button", { class: "rename", ...rename, ...label }, h("span", {}, title), icon("pencil"));
    return h("div", { class: "heading" }, h("h2", {}, name), h("p", { class: "dim" }, facts));
  }
  const give = h("button", { class: "rename small", ...rename }, icon("pencil"), h("span", {}, "Name this scene"));
  return h("div", { class: "heading" }, h("h2", {}, title), h("div", { class: "facts dim" }, facts, give));
}

/** For a scene that another tab holds. */
function waitAct(shelf) {
  const { looking } = shelf.state;
  const more = { "data-key": "main", disabled: looking };
  return [
    h("p", { class: "note" }, "Open in another tab. Close it there first."),
    button(looking ? "Looking" : "Try again", shelf.tryAgain, "btn--accent main", more),
  ];
}

/** The microphone hears those who play already. */
function headphones(cast) {
  if (cast.length === 0) return null;
  const others = cast.length === 1 ? `the ${CHARACTERS[cast[0]].name}` : "the others";
  return h("p", { class: "dim hint-line" }, `Wear headphones: the microphone hears ${others} too.`);
}

/** What to do with the open scene: one filled button and at most one line. */
export function mainAct(shelf, scene) {
  if (scene?.isElsewhere) return waitAct(shelf);
  const waiting = scene ? waitingWords(scene) : "";
  return [
    waiting && h("p", { class: "note" }, `${waiting}. Decide in AR.`),
    button("Start AR", shelf.startAr, "btn--accent main", { "data-key": "main" }),
    scene && !waiting && headphones(castOf(scene)),
  ];
}

// ---- what is said once ----

export function notice(shelf) {
  const { notice: said } = shelf.state;
  if (said === null) return null;
  const close = h(
    "button",
    { type: "button", class: "close", "aria-label": "Close", click: shelf.dismiss },
    icon("close"),
  );
  return h("div", { class: `notice ${said.isBad ? "bad" : ""}` }, h("p", {}, said.text), close);
}

/** Once: the phone may clear the scenes. */
export function warning(shelf) {
  const { isWarned, saving } = shelf.state;
  if (!isWarned) return null;
  return h(
    "div",
    { class: "notice warning" },
    h("p", {}, "When your phone runs full, it may delete scenes. Save a copy of those you want to keep."),
    h(
      "div",
      { class: "pair" },
      button(saving ? "Saving" : "Save a copy of this one", shelf.save, "", {
        "data-key": "warn-save",
        disabled: saving,
      }),
      button("OK", shelf.settle),
    ),
  );
}

export const opening = (shelf) =>
  h(
    "div",
    { class: "opening" },
    h("h2", {}, "Opening the file"),
    h("div", { class: "bar" }, h("i", { style: `animation-duration: ${shelf.state.file.seconds}s` })),
  );

export function saveACopy(shelf, scene, label = "Save a copy") {
  const { saving } = shelf.state;
  return button(saving ? "Saving" : label, shelf.save, "", { "data-key": "save", disabled: saving });
}

/** Asks before the open scene goes, and offers the copy that stays. */
export function deleteQuestion(shelf, scene) {
  const n = scene.takes.length;
  return [
    h("h2", {}, `Delete "${titleOf(shelf.state.scenes, scene)}"?`),
    h("p", {}, `${n === 1 ? "1 take" : `${n} takes`} with voice and movement. This cannot be undone.`),
    h("p", { class: "dim" }, savedWords(scene)),
    !scene.savedAt && saveACopy(shelf, scene, "Save a copy first"),
    button("Delete for good", shelf.remove, "danger", { disabled: shelf.state.saving }),
    button("Keep it", () => shelf.show(null)),
  ];
}

// ---- the page ----

/**
 * Draws a page from its state, again after every change.
 * @param {{ shelf, draw(state): Node[], sheets: Record<string, (scene) => Node[]>, moves?: boolean }} page
 *   `sheets`: what comes up from the bottom edge, by name; `moves`: a scene
 *   that is opened is seen going to its new place
 */
export function mountPage({ shelf, draw, sheets, moves = false }) {
  const main = document.querySelector("main");
  const sheet = h("dialog", { class: "from-below", "aria-label": "Scenes and files" });
  const live = h("p", { class: "unseen", role: "status" });
  document.body.append(live, sheet);
  sheet.addEventListener("cancel", (event) => {
    event.preventDefault();
    shelf.show(null);
  });
  sheet.addEventListener("click", (event) => event.target === sheet && shelf.show(null));

  /** Fills `box` and gives the focus back to what had it. */
  function fill(box, nodes) {
    const key = box.contains(document.activeElement) && document.activeElement.dataset.key;
    box.replaceChildren(...nodes.flat().filter(Boolean));
    const first = box.querySelector("[data-first]");
    const same = key ? box.querySelector(`[data-key="${key}"]`) : null;
    (first ?? same)?.focus({ preventScroll: true });
  }
  function drawSheet() {
    const { state } = shelf;
    const isOpen = state.sheet !== null;
    if (isOpen)
      fill(sheet, [
        h(
          "div",
          { class: `inside ${state.sheet}`, tabindex: "-1", autofocus: true },
          sheets[state.sheet](openOf(state)).flat().filter(Boolean),
        ),
      ]);
    if (isOpen === sheet.open) return;
    if (isOpen) sheet.showModal();
    else sheet.close();
  }

  const placeOf = ({ openId, file }) => `${openId} ${file !== null}`;
  let place = placeOf(shelf.state);
  function render() {
    const { state } = shelf;
    const hasMoved = place !== placeOf(state);
    place = placeOf(state);
    const paint = () => {
      fill(main, draw(shelf.state));
      if (hasMoved) scrollTo(0, 0);
    };
    live.textContent = state.file ? "Opening the file" : (state.notice?.text ?? "");
    drawSheet();
    const isCalm = !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches;
    // A next change may cut the way of a card short: that is no error.
    if (moves && hasMoved && !isCalm) document.startViewTransition(paint).ready.catch(() => {});
    else paint();
  }
  shelf.subscribe(render);
  render();
}
