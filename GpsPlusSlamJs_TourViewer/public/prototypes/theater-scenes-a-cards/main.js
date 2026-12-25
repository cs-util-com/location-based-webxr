// The scenes as cards: the open one on top and larger, the others below. A tap
// on a card opens it, and it goes to the top.
import { mountPanel } from "../theater-scenes-shared/panel.js";
import {
  WELCOME,
  button,
  deleteQuestion,
  h,
  heading,
  icon,
  mainAct,
  mountPage,
  notice,
  opening,
  saveACopy,
  stage,
  strip,
  warning,
} from "../theater-scenes-shared/parts.js";
import { canBegin, createShelf, openOf, othersOf } from "../theater-scenes-shared/shelf.js";
import {
  clock,
  dayAndTime,
  lengthOf,
  originWords,
  savedWords,
  titleOf,
  waitingWords,
} from "../theater-scenes-shared/words.js";

const shelf = createShelf();
/** So that the browser shows where a card goes. */
const goesAs = (scene) => `view-transition-name: scene-${scene.id}`;

function openCard(s, scene) {
  const hasTakes = scene.takes.length > 0;
  const more = {
    type: "button",
    class: "round",
    "data-key": "more",
    "aria-label": "Copy or delete",
    click: () => shelf.show("more"),
  };
  const origin = originWords(s.scenes, scene);
  return h(
    "section",
    { class: "card open", style: goesAs(scene), "aria-label": "The open scene" },
    h(
      "div",
      { class: "top" },
      heading(shelf, scene),
      hasTakes && !scene.isElsewhere && s.draft === null && h("button", more, icon("more")),
    ),
    origin && h("p", { class: "origin" }, origin),
    hasTakes && h("div", { class: `play ${scene.isElsewhere ? "away" : ""}` }, stage(scene), strip(scene)),
    mainAct(shelf, scene),
  );
}

/** A scene that a tap opens. */
function card(s, scene) {
  const title = titleOf(s.scenes, scene);
  const marks = [
    originWords(s.scenes, scene, true),
    scene.isElsewhere && "Open in another tab",
    waitingWords(scene).replace(" yet", ""),
  ].filter(Boolean);
  return h(
    "li",
    {},
    h(
      "button",
      { type: "button", class: "card", style: goesAs(scene), "data-key": scene.id, click: () => shelf.open(scene.id) },
      stage(scene),
      h("div", { class: "ends" }, strip(scene), h("span", { class: "dim" }, clock(lengthOf(scene)))),
      h("strong", {}, title),
      scene.name && h("span", { class: "dim" }, dayAndTime(scene.at)),
      marks.map((mark) => h("span", { class: "mark" }, mark)),
    ),
  );
}

const ways = (s) =>
  h(
    "div",
    { class: canBegin(s) ? "pair" : "ways" },
    canBegin(s) && button("New scene", shelf.begin),
    button("Open a file", () => shelf.openFile()),
  );

const welcome = () =>
  h(
    "section",
    { class: "welcome" },
    stage(WELCOME),
    h("h1", {}, "AR theater"),
    h(
      "p",
      {},
      "Act a character with your phone: your voice, your steps, your turns. A figure plays it back in your room.",
    ),
    mainAct(shelf, null),
    button("Open a file", () => shelf.openFile()),
    h("p", { class: "dim hint-line" }, "What you record stays on this phone."),
  );

function draw(s) {
  const scene = openOf(s);
  const others = othersOf(s);
  const isBusy = s.file !== null;
  if (s.scenes.length === 0 && !isBusy) return [notice(shelf), welcome()];
  const top = isBusy
    ? h("section", { class: "card open" }, opening(shelf), button("Cancel", shelf.callOff))
    : scene && openCard(s, scene);
  return [
    h(
      "div",
      { class: "first" },
      h("h1", { class: "app" }, "AR theater"),
      notice(shelf),
      top,
      !isBusy && warning(shelf),
    ),
    // While a file is opened the others wait: a tap would call it off unasked.
    h(
      "section",
      { class: "others", inert: isBusy, "aria-label": "Scenes" },
      others.length > 0 && h("h2", {}, top ? "Other scenes" : "Your scenes"),
      !isBusy && ways(s),
      h(
        "ul",
        {},
        others.map((one) => card(s, one)),
      ),
    ),
  ];
}

mountPage({
  shelf,
  draw,
  moves: true,
  sheets: {
    more: (scene) => [
      h("h2", {}, titleOf(shelf.state.scenes, scene)),
      h("p", { class: "dim" }, `${savedWords(scene)}. A copy holds voice and movement.`),
      saveACopy(shelf, scene),
      button("Delete this scene", () => shelf.show("delete")),
      button("Close", () => shelf.show(null), "plain"),
    ],
    delete: (scene) => deleteQuestion(shelf, scene),
  },
});
mountPanel(shelf);
