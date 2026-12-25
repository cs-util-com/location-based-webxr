// The page is about the open scene only. What is used often sits at the bottom
// edge: Start AR, and one line that leads to the other scenes.
import { mountPanel } from "../theater-scenes-shared/panel.js";
import {
  WELCOME,
  button,
  deleteQuestion,
  h,
  heading,
  heads,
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

/** A scene that a tap opens. */
function row(s, scene) {
  const facts = [scene.name && dayAndTime(scene.at), clock(lengthOf(scene))].filter(Boolean).join(" · ");
  const marks = [originWords(s.scenes, scene), scene.isElsewhere && "Open in another tab", waitingWords(scene)];
  return h(
    "li",
    {},
    h(
      "button",
      { type: "button", class: "pick", "data-key": scene.id, click: () => shelf.open(scene.id) },
      heads(scene),
      h(
        "span",
        { class: "words" },
        h("strong", {}, titleOf(s.scenes, scene)),
        h("span", { class: "dim" }, facts),
        marks.filter(Boolean).map((mark) => h("span", { class: "mark" }, mark)),
      ),
      strip(scene),
    ),
  );
}
const rows = (s) =>
  h(
    "ul",
    {},
    othersOf(s).map((scene) => row(s, scene)),
  );

const ways = (s) =>
  h(
    "div",
    { class: canBegin(s) ? "pair" : "ways" },
    canBegin(s) && button("New scene", shelf.begin),
    button("Open a file", () => shelf.openFile()),
  );

/** The one line that leads away from the open scene. */
function toOthers(s) {
  const n = othersOf(s).length;
  const both = canBegin(s) ? "New scene or open a file" : "Open a file";
  const words = n === 0 ? both : n === 1 ? "1 other scene" : `${n} other scenes`;
  const go = { type: "button", class: "line", "data-key": "others", click: () => shelf.show("others") };
  return h("button", go, h("span", {}, words), n > 0 && h("span", { class: "dim" }, both), icon("next"));
}

function sceneView(s, scene) {
  const hasTakes = scene.takes.length > 0;
  const origin = originWords(s.scenes, scene);
  return [
    heading(shelf, scene),
    origin && h("p", { class: "mark" }, origin),
    h(
      "div",
      { class: `play ${scene.isElsewhere ? "away" : ""} ${hasTakes ? "" : "bare"}` },
      hasTakes && [stage(scene), strip(scene, true)],
    ),
    hasTakes &&
      !scene.isElsewhere &&
      h(
        "div",
        { class: "files" },
        saveACopy(shelf, scene),
        button("Delete", () => shelf.show("delete"), "plain", { "aria-label": "Delete this scene" }),
        h("p", { class: "dim" }, savedWords(scene)),
      ),
  ];
}

const page = (content, foot) => [
  h("div", { class: "content" }, content.flat().filter(Boolean)),
  h("footer", {}, foot.flat().filter(Boolean)),
];

function draw(s) {
  const scene = openOf(s);
  if (s.file !== null)
    return page(
      [h("h1", { class: "app" }, "AR theater"), h("div", { class: "play" }, opening(shelf))],
      [button("Cancel", shelf.callOff, "main")],
    );
  if (s.scenes.length === 0) {
    const words =
      "Act a character with your phone: your voice, your steps, your turns. A figure plays it back in your room.";
    const says = h("p", { class: "dim hint-line" }, "What you record stays on this phone.");
    return page(
      [h("h1", {}, "AR theater"), h("p", {}, words), h("div", { class: "play" }, stage(WELCOME))],
      [notice(shelf), mainAct(shelf, null), button("Open a file", () => shelf.openFile()), says],
    );
  }
  const name = h("h1", { class: "app" }, "AR theater");
  if (scene === null)
    return page([name, h("h2", { class: "yours" }, "Your scenes"), rows(s)], [notice(shelf), ways(s)]);
  return page([name, sceneView(s, scene)], [notice(shelf), warning(shelf), mainAct(shelf, scene), toOthers(s)]);
}

mountPage({
  shelf,
  draw,
  sheets: {
    // The newest is the first; the ways to another one stay at the thumb.
    others: () => [
      othersOf(shelf.state).length > 0 && [h("h2", {}, "Other scenes"), rows(shelf.state)],
      ways(shelf.state),
    ],
    delete: (scene) => deleteQuestion(shelf, scene),
  },
});
mountPanel(shelf);
