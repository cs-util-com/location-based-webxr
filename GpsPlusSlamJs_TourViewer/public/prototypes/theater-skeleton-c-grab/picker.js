// The choice of a figure: saved ones, a picture file, built-in and drawn ones.
import { BUILT_IN, builtIn, drawn, fromFile, fromSaved, listSaved } from "../theater-skeleton-shared/figures.js";

const DRAWN = ["robot", "lady", "plain", "arms-up", "wave", "rabbit"];

/** A small picture of a look, for a button. */
export function thumbOf({ pictures: { idle } }) {
  const canvas = document.createElement("canvas");
  canvas.height = 176;
  canvas.width = Math.round((idle.width * canvas.height) / idle.height);
  canvas.getContext("2d").drawImage(idle, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** @param {(load: () => Promise<object>) => void} choose is told how to get
 *  the look that was picked; `load` rejects with words to show */
export function createPicker(dialog, choose) {
  const [list, file] = [dialog.querySelector("#figures"), dialog.querySelector("#file")];
  const pick = (load) => {
    dialog.close();
    choose(load);
  };
  const button = (name, tapped, className = "") => {
    const node = Object.assign(document.createElement("button"), { type: "button", className, textContent: name });
    node.addEventListener("click", tapped);
    return node;
  };
  file.addEventListener("change", () => {
    const [chosen] = file.files;
    file.value = "";
    if (chosen) pick(() => fromFile(chosen));
  });
  dialog.addEventListener("click", (event) => event.target === dialog && dialog.close());

  let filled = false;
  async function fill() {
    filled = true;
    const ready = [...BUILT_IN.map(({ id }) => () => builtIn(id)), ...DRAWN.map((id) => () => drawn(id))];
    list.append(button("Your picture", () => file.click(), "file"));
    // One after the other, so the page stays quick while they are painted.
    for (const make of ready) {
      await new Promise((done) => setTimeout(done));
      const look = make();
      const node = button(look.name, () => pick(async () => look));
      node.prepend(thumbOf(look));
      list.append(node);
    }
  }
  async function showSaved() {
    for (const old of list.querySelectorAll(".saved")) old.remove();
    // A browser that keeps none still has all the others.
    const saved = await listSaved().catch(() => []);
    for (const character of saved.reverse()) {
      const node = button(character.name, () => pick(() => fromSaved(character)), "saved");
      list.prepend(node);
      fromSaved(character).then((look) => node.prepend(thumbOf(look)), () => {});
    }
  }
  return () => {
    dialog.showModal();
    if (!filled) fill();
    showSaved();
  };
}
