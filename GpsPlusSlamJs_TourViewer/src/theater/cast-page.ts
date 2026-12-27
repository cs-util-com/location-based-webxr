/**
 * Draws the page on which a person puts together who plays, and hands on what
 * is tapped, dragged and written there.
 *
 * Sidecar: `cast-page.ts.md`.
 */

import type { CastEditor } from "./cast-editor";
import type { CastTab } from "./cast-slice";
import { createCastStage } from "./cast-stage";
import { HEIGHTS, type castView } from "./cast-view";
import type { FigureShow } from "./figure-show";
import { sizeOfFigure } from "./own-figure";
import {
  elementIn,
  setButton,
  setLine,
  setOffer,
  setText,
  whenChanged,
} from "./page-elements";
import type { StartButton } from "./page-button";
import { createPictures, type PictureOf } from "./scene-picture";
import { createTextPage } from "./text-page";
import type { TheaterDevice } from "./theater-device";

type View = NonNullable<ReturnType<typeof castView>>;
type FigureView = NonNullable<View["figure"]>;
type SheetView = NonNullable<View["sheet"]>;

interface CastPageOptions {
  readonly editor: CastEditor;
  readonly device: Pick<TheaterDevice, "characters" | "showFigure">;
  readonly pictureOf: PictureOf;
  /** Goes into AR. */
  readonly start: () => void;
  readonly writeAgain: () => void;
  /** What a tap does, unless it was meant for what stood there before. */
  readonly onTap: (run: () => void) => () => void;
}

/** How near the neck may come to the crown and to the feet, parts of the
 *  picture's height. */
const NECK = { belowCrown: 0.03, lowest: 0.85 } as const;
/** What a key moves it by. */
const NECK_STEP = 0.01;

/** What puts a sheet away. */
const CLOSES = {
  ...{ add: "Cancel", name: "Back", remove: "Keep", speakers: "Cancel" },
} as const;

const TABS: readonly CastTab[] = ["picture", "head", "height"];

/** Draws into `#cast-page` of `theater.html`. */
export function createCastPage(
  main: HTMLElement,
  { editor, device, pictureOf, start, writeAgain, onTap }: CastPageOptions,
): { render(view: View | null): void } {
  const doc = main.ownerDocument;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
    elementIn<T>(main, selector);
  const show = createPictures(pictureOf);
  const hear = (button: HTMLElement, run: () => void): void =>
    button.addEventListener("click", onTap(run));
  let shown: View | null = null;

  // ---- above, and the stage ----

  const [undo, redo] = (["undo", "redo"] as const).map((does) => {
    const button = $<HTMLButtonElement>(`[data-does="${does}"]`);
    hear(button, () => editor[does]());
    return button;
  }) as [HTMLButtonElement, HTMLButtonElement];
  const trouble = $(".trouble");
  const more = $<HTMLButtonElement>(".more");
  const mainButton = $<HTMLButtonElement>(".main");
  const stage = createCastStage($(".who .standing"), {
    show,
    onTap: (actorId) => onTap(() => editor.show(actorId))(),
  });
  const back = $<HTMLButtonElement>('[data-does="back"]');
  hear(back, () => editor.back());
  hear(more, () => editor.ask("new"));
  hear(mainButton, () => {
    if (shown?.does === "add") editor.ask("new");
    else start();
  });
  hear(elementIn(trouble, "button"), writeAgain);
  const textPage = createTextPage(main, { editor, hear });

  /** Only a picture: what it does is said to whoever does not see it. */
  function drawStep(button: HTMLButtonElement, step: StartButton): void {
    button.disabled = step.isDisabled;
    button.setAttribute("aria-label", step.label);
  }

  // ---- one figure ----

  const large = $(".large");
  const name = $<HTMLInputElement>("#figure-name");
  const neck = $(".neck");
  const speech = $(".hello");
  const notice = $(".notice");
  const cutLines = [...main.querySelectorAll<HTMLElement>(".cut-from")];
  for (const line of cutLines) {
    hear(elementIn(line, "button"), () => void editor.useWhole());
  }
  /** One of them is at the figure, one where its name is asked. */
  function drawCutFrom(view: View): void {
    const { figure, sheet } = view;
    const inSheet = sheet?.is === "name" ? sheet.cutFrom : null;
    for (const line of cutLines) {
      const isInSheet = line.closest("dialog") !== null;
      const cut = isInSheet ? inSheet : (figure?.cutFrom ?? null);
      line.hidden = cut === null;
      if (cut === null) continue;
      setText(elementIn(line, "p"), cut.text);
      setButton(elementIn(line, "button"), cut.whole);
    }
  }
  const height = $<HTMLInputElement>(".slider");
  Object.assign(height, {
    min: `${HEIGHTS.least}`,
    max: `${HEIGHTS.most}`,
    step: `${HEIGHTS.step}`,
  });
  const besideBox = $(".large .standing");
  const beside = createCastStage(besideBox, { show });

  /** What moves on the canvas; `null` while no figure is open, `flat` where the
   *  browser cannot draw it. */
  let moving: FigureShow | "flat" | null = null;
  /** What of it is there, or on its way. */
  let look = "";
  let proofs = 0;
  let isThere = false;
  let isSpeaking = false;
  /** It nods as soon as it is there. */
  let isDue = false;
  /** The slider stands elsewhere than at the height that is stored. */
  let isSliding = false;
  let restsAt = "";
  /** Where a finger has the neck now. */
  let pulled: number | null = null;

  const neckOf = (): number | null =>
    pulled ?? shown?.figure?.figure?.neck ?? null;
  function placeNeck(): void {
    const at = neckOf();
    const figure = shown?.figure?.figure ?? null;
    if (at === null || figure === null || !isShow(moving)) return;
    const { sizeM } = sizeOfFigure(figure);
    neck.style.top = `${moving.yOf((1 - at) * sizeM)}px`;
    neck.setAttribute("aria-valuenow", String(Math.round((1 - at) * 100)));
  }

  function openShow(): FigureShow | "flat" {
    // One that was let go of cannot be drawn on again.
    const old = elementIn<HTMLCanvasElement>(large, "canvas");
    const canvas = old.cloneNode() as HTMLCanvasElement;
    old.replaceWith(canvas);
    try {
      return device.showFigure(canvas, {
        onFit: placeNeck,
        onSpeaking(is) {
          isSpeaking = is;
          speech.hidden = !is || shown?.figure?.tab !== "picture";
        },
        isCalm:
          doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")
            .matches === true,
      });
    } catch {
      return "flat";
    }
  }
  function closeShow(): void {
    if (isShow(moving)) moving.dispose();
    moving = null;
    look = "";
    pulled = null;
    isSliding = false;
    isDue = false;
    isSpeaking = false;
    speech.hidden = true;
  }
  async function showLook(view: FigureView): Promise<void> {
    look = view.look;
    isThere = false;
    const found = await editor.lookOf(view.actorId);
    if (look !== view.look || !isShow(moving)) return;
    moving.show(found);
    isThere = true;
    proveIfDue();
  }
  function proveIfDue(): void {
    if (!isDue || !isThere || !isShow(moving)) return;
    isDue = false;
    moving.prove();
  }

  const tabsBox = $(".tabs");
  const panels = TABS.map((is) => [is, $(`#cast-panel-${is}`)] as const);
  const makeTabs = whenChanged((tabs: FigureView["tabs"]) => {
    tabsBox.replaceChildren(
      ...tabs.map(({ is, label }) => {
        const tab = doc.createElement("button");
        tab.type = "button";
        tab.id = `cast-tab-${is}`;
        tab.dataset["is"] = is;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", `cast-panel-${is}`);
        tab.textContent = label;
        tab.addEventListener("click", () => editor.tab(is));
        return tab;
      }),
    );
    // Without tabs there is one panel, which is none of several.
    for (const [is, panel] of panels) {
      if (tabs.length > 0) {
        panel.setAttribute("role", "tabpanel");
        panel.setAttribute("aria-labelledby", `cast-tab-${is}`);
      } else {
        panel.removeAttribute("role");
        panel.removeAttribute("aria-labelledby");
      }
    }
  });
  function drawTabs({ tabs, tab }: FigureView): void {
    const hadFocus = tabsBox.contains(doc.activeElement);
    makeTabs(tabs);
    tabsBox.hidden = tabs.length === 0;
    for (const button of tabsBox.querySelectorAll("button")) {
      const isOn = button.dataset["is"] === tab;
      button.setAttribute("aria-selected", String(isOn));
      // One stop for the key that goes on; arrows go from one to the next.
      button.tabIndex = isOn ? 0 : -1;
      if (isOn && hadFocus) button.focus({ preventScroll: true });
    }
    for (const [is, panel] of panels) panel.hidden = is !== tab;
  }
  tabsBox.addEventListener("keydown", (event) => {
    const view = shown?.figure;
    if (!view) return;
    const n = view.tabs.length;
    const at = view.tabs.findIndex((one) => one.is === view.tab);
    const goTo = new Map([
      ["ArrowRight", (at + 1) % n],
      ["ArrowLeft", (at + n - 1) % n],
      ["Home", 0],
      ["End", n - 1],
    ]).get(event.key);
    if (goTo === undefined) return;
    event.preventDefault();
    editor.tab(view.tabs[goTo]!.is);
  });
  function drawFigure(view: FigureView | null, all: View): void {
    const under = all.text === null ? "stage" : "text";
    main.dataset["layer"] = view === null ? under : "figure";
    if (view === null) {
      if (moving !== null) closeShow();
      return;
    }
    moving ??= openShow();
    const { figure, tab } = view;
    main.dataset["tab"] = tab;
    if (name.value !== view.name) name.value = view.name;
    large.parentElement!.setAttribute("aria-label", view.name);
    drawTabs(view);

    const isFlat = moving === "flat";
    const isBeside = view.beside.length > 0 || isFlat;
    if (isBeside && besideBox.hidden) beside.retry();
    besideBox.hidden = !isBeside;
    elementIn(large, "canvas").toggleAttribute("data-away", isBeside);
    $(".again").hidden = isBeside;
    if (isBeside) {
      const one = all.stage.find((o) => o.actorId === view.actorId)!;
      beside.draw(view.beside.length > 0 ? view.beside : [one]);
    }
    neck.hidden = tab !== "head" || isFlat;
    if (figure !== null && !isSliding) {
      height.value = String(figure.heightM);
      // It knows only its own steps.
      restsAt = height.value;
      sayHeight(figure.heightM);
    }

    notice.hidden = view.notice === null;
    if (view.notice !== null) {
      setText(elementIn(notice, "strong"), view.notice.title);
      setText(elementIn(notice, "p"), view.notice.text);
      setOffer(elementIn(notice, "button"), view.notice.button);
    }
    setText(speech, view.says);
    speech.hidden = !isSpeaking || tab !== "picture";
    setButton($(".another"), view.another);
    setButton($(".remove"), view.remove);

    if (view.proofs !== proofs) {
      proofs = view.proofs;
      isDue = true;
    }
    if (view.look !== look) void showLook(view);
    else proveIfDue();
    placeNeck();
  }
  // ---- its name, its height, its neck ----

  // A back gesture ends the writing without a `change`.
  name.addEventListener("input", () => editor.write(name.value));
  name.addEventListener("change", () => editor.rename(name.value));
  name.addEventListener("keydown", (event) => {
    if (event.key === "Escape") editor.write(null);
    if (event.key === "Enter" || event.key === "Escape") name.blur();
  });

  function sayHeight(heightM: number): void {
    const words = `${heightM.toFixed(2)}\u00a0m`;
    setText($("output"), words);
    height.setAttribute("aria-valuetext", words);
  }
  function drawHeight(heightM: number): void {
    const view = shown?.figure;
    if (!view?.figure) return;
    sayHeight(heightM);
    beside.resize(
      view.actorId,
      sizeOfFigure({ ...view.figure, heightM }).sizeM,
    );
  }
  height.addEventListener("input", () => {
    // No `change` comes from one that is let go where it was.
    isSliding = height.value !== restsAt;
    const heightM = shown?.figure?.figure?.heightM;
    drawHeight(isSliding || !heightM ? height.valueAsNumber : heightM);
  });
  function endSlide(): void {
    const heightM = shown?.figure?.figure?.heightM;
    isSliding = false;
    if (heightM === undefined) return;
    height.value = restsAt;
    drawHeight(heightM);
  }
  height.addEventListener("change", () => {
    isSliding = false;
    if (height.value !== restsAt) editor.setHeight(height.valueAsNumber);
    // It may not have been changed.
    endSlide();
  });
  // The browser takes the finger away: nothing was chosen.
  height.addEventListener("pointercancel", endSlide);

  function pull(to: number): void {
    const crownTop = shown?.figure?.figure?.crownTop ?? 0;
    const highest = crownTop + NECK.belowCrown;
    pulled = Math.min(NECK.lowest, Math.max(highest, to));
    placeNeck();
  }
  function letGoOfNeck(isMeant: boolean): void {
    const to = pulled;
    pulled = null;
    if (isMeant && to !== null && isShow(moving)) {
      editor.setNeck(to, moving.neckXAt(to));
      editor.prove();
    }
    placeNeck();
  }
  large.addEventListener("pointerdown", (event) => {
    const figure = shown?.figure;
    const from = neckOf();
    const isButton = (event.target as Element).closest("button") !== null;
    if (figure?.tab !== "head" || !figure.figure || isButton) return;
    if (from === null || !isShow(moving) || !event.isPrimary) return;
    const { sizeM } = sizeOfFigure(figure.figure);
    const tallPx = moving.yOf(0) - moving.yOf(sizeM);
    // It keeps its distance to the finger, which would hide it.
    const move = (now: PointerEvent): void =>
      pull(from + (now.clientY - event.clientY) / tallPx);
    const over = (last: PointerEvent): void => {
      large.removeEventListener("pointermove", move);
      large.removeEventListener("pointerup", over);
      large.removeEventListener("pointercancel", over);
      letGoOfNeck(last.type === "pointerup");
    };
    large.setPointerCapture(event.pointerId);
    large.addEventListener("pointermove", move);
    large.addEventListener("pointerup", over);
    large.addEventListener("pointercancel", over);
  });
  const KEYS: Readonly<Record<string, number>> = {
    ArrowUp: -NECK_STEP,
    ArrowDown: NECK_STEP,
  };
  neck.addEventListener("keydown", (event) => {
    const by = KEYS[event.key];
    const from = neckOf();
    if (by === undefined || from === null) return;
    event.preventDefault();
    pull(from + by);
  });
  neck.addEventListener("keyup", (event) => {
    if (KEYS[event.key] !== undefined) letGoOfNeck(true);
  });

  hear($(".again"), () => editor.prove());
  hear($(".another"), () => editor.ask("open"));
  hear($(".remove"), () => editor.remove());
  hear(elementIn(notice, "button"), () => void editor.takeBehindAway());

  // ---- from the bottom edge ----

  const dialog = $<HTMLDialogElement>("dialog");
  const parts = new Map(
    [...dialog.querySelectorAll<HTMLElement>("[data-sheet]")].map(
      (part) => [part.dataset["sheet"], part] as const,
    ),
  );
  const asks = $("#cast-asks");
  const file = $<HTMLInputElement>("#cast-file");
  const newName = $<HTMLInputElement>("#cast-name");
  const tiles = $(".tiles");
  const close = $<HTMLButtonElement>(".close");
  const faces = new Map<string, HTMLButtonElement>();
  /** Those of them that did not get their picture. */
  const faceless = new Set<string>();

  hear($('[data-choice="file"]'), () => file.click());
  file.addEventListener("change", () => {
    const [chosen] = file.files ?? [];
    // So that the same file can be chosen again.
    file.value = "";
    if (chosen) void editor.pick({ is: "file", file: chosen });
  });
  function faceOf(id: string, run: () => void): HTMLButtonElement {
    const known = faces.get(id);
    if (known !== undefined) return known;
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "choice";
    const face = doc.createElement("canvas");
    face.width = face.height = 128;
    button.append(face, doc.createElement("span"));
    hear(button, run);
    faces.set(id, button);
    paintFace(id);
    return button;
  }
  /** Without its picture it still has its name. */
  function paintFace(id: string): void {
    const face = elementIn<HTMLCanvasElement>(faces.get(id)!, "canvas");
    faceless.delete(id);
    device.characters.paintFace(id, face).catch(() => void faceless.add(id));
  }
  function drawChoices({
    painted,
    saved,
    hasRoom,
    trouble: why,
    reads,
  }: Extract<SheetView, { is: "add" }>): void {
    const all = [
      ...saved.map(({ id, name: called }) => ({
        ...{ called, id },
        source: { is: "saved", id } as const,
      })),
      ...painted.map(({ libraryId, name: called }) => ({
        ...{ called, id: libraryId },
        source: { is: "painted", libraryId } as const,
      })),
    ];
    const wanted = all.map(({ id, called, source }) => {
      const tile = faceOf(id, () => void editor.pick(source));
      setText(elementIn(tile, "span"), called);
      return tile;
    });
    for (const tile of faces.values()) {
      if (!wanted.includes(tile)) tile.remove();
    }
    const last = elementIn(tiles, "a");
    wanted.forEach((tile, i) => {
      if (tiles.children[i + 1] !== tile) {
        tiles.insertBefore(tile, tiles.children[i + 1] ?? last);
      }
    });
    const builtIn = painted.map(({ libraryId }) => faces.get(libraryId));
    for (const tile of tiles.querySelectorAll("button")) {
      tile.disabled = reads !== "" || !(hasRoom || builtIn.includes(tile));
    }
    // One that is made there would not fit either.
    last.toggleAttribute("inert", !hasRoom);
    setLine(elementIn(parts.get("add")!, ".trouble"), why);
  }
  function drawSheet(page: View | null): void {
    if (page?.sheet === undefined || page.sheet === null) {
      if (dialog.open) dialog.close();
      return;
    }
    const { sheet: view, said, mayClose } = page;
    const isNew = !dialog.open || dialog.dataset["is"] !== view.is;
    dialog.dataset["is"] = view.is;
    for (const [is, part] of parts) part.hidden = is !== view.is;
    setText(asks, view.title);
    setText(close, CLOSES[view.is]);
    close.disabled = !mayClose;
    const reads = view.is === "add" ? view.reads : "";
    const isReading = reads !== "";
    const line = elementIn(dialog, ":scope > .said");
    setLine(line, reads || (said?.text ?? ""));
    line.setAttribute("aria-busy", String(isReading));
    line.classList.toggle("bad", !isReading && said?.isBad === true);
    if (isNew && view.is === "add") faceless.forEach(paintFace);
    if (view.is === "add") drawChoices(view);
    if (view.is === "name") {
      if (newName.value !== view.name) newName.value = view.name;
      setButton(elementIn(parts.get("name")!, '[type="submit"]'), view.add);
    }
    if (view.is === "remove") {
      setText(elementIn(parts.get("remove")!, "p"), view.text);
      setButton(elementIn(parts.get("remove")!, "button"), view.yes);
    }
    if (view.is === "speakers") textPage.renderSpeakers(view);
    if (!isNew) return;
    if (!dialog.open) dialog.showModal();
    // A keyboard comes only where there is no name to be taken as it is.
    const isAsked = view.is === "name" && view.name === "";
    (isAsked ? newName : asks).focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }
  newName.addEventListener("input", () => editor.type(newName.value));
  elementIn(dialog, "form").addEventListener("submit", (event) => {
    event.preventDefault();
    void editor.add();
  });
  hear(elementIn(parts.get("remove")!, "button"), () => editor.confirmRemove());
  hear(close, () => editor.back());
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    editor.back();
  });
  // A browser may close it without asking.
  dialog.addEventListener("close", () => {
    if (dialog.open || !shown?.sheet) return;
    editor.back();
    if (shown?.sheet) drawSheet(shown);
  });
  dialog.addEventListener("click", (event) => {
    // Its own edge belongs to it as well.
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const isInX = event.clientX > left && event.clientX < right;
    const isInY = event.clientY > top && event.clientY < bottom;
    if (event.target === dialog && !(isInX && isInY)) {
      onTap(() => editor.back())();
    }
  });

  // ---- all of it ----

  function drawSaid(line: HTMLElement, said: View["said"]): void {
    setLine(line, said?.text ?? "");
    line.classList.toggle("bad", said?.isBad === true);
  }
  /** The layer on which the person goes on begins with whom it is about. A
   *  sheet has its own place, and gives the focus back when it closes, unless
   *  what had it is gone. */
  function moveFocus(to: View, from: View | null): void {
    const { actorId } = to.figure ?? {};
    const was = from?.figure?.actorId;
    const isLost = from?.sheet && doc.activeElement === doc.body;
    const isText = to.text !== null;
    const wasText = from !== null && from.text !== null;
    const isSame = from !== null && actorId === was && isText === wasText;
    if (to.sheet !== null || (isSame && !isLost)) return;
    // Those stay where they are, to be tapped again.
    const steps: (Element | null)[] = [undo, redo].filter((o) => !o.disabled);
    if (steps.includes(doc.activeElement)) return;
    if (actorId !== undefined) {
      return large.parentElement!.focus({ preventScroll: true });
    }
    if (was !== undefined && stage.focus(was)) return;
    if (wasText && !isText) return textPage.focusEntry();
    $("h1").focus({ preventScroll: true });
  }
  const render = whenChanged((view: View | null) => {
    const before = shown;
    const hadFigure = before?.figure ?? null;
    shown = view;
    if (view === null) {
      closeShow();
      drawSheet(null);
      return;
    }
    const { figure, sheet, said } = view;
    setText($("h1"), view.text === null ? view.title : "The text");
    back.disabled = !view.mayClose;
    drawStep(undo, view.undo);
    drawStep(redo, view.redo);
    trouble.hidden = view.trouble === null;
    if (view.trouble !== null) {
      setText(elementIn(trouble, "p"), view.trouble.text);
      setButton(elementIn(trouble, "button"), view.trouble.again);
    }
    main.toggleAttribute("data-empty", view.stage.length === 0);
    more.disabled = view.more.isDisabled;
    setText(elementIn(more, "span"), view.more.label);
    setButton(mainButton, view.main);
    const isUnder = sheet !== null;
    const isOnStage = figure === null && view.text === null && !isUnder;
    drawSaid($("footer .said"), isOnStage ? said : null);
    setLine($(".hint"), isOnStage && said !== null ? "" : view.hint);
    drawSaid($(".panel .said"), figure !== null && !isUnder ? said : null);
    drawFigure(figure, view);
    textPage.render(view);
    // Now it has its place.
    if (figure === null) {
      if (before === null || hadFigure !== null) stage.retry();
      stage.draw(view.stage);
    }
    drawCutFrom(view);
    drawSheet(view);
    moveFocus(view, before);
    if (figure?.actorId !== hadFigure?.actorId && figure !== null) {
      $(".panel").scrollTop = 0;
    }
  });
  return { render };
}

const isShow = (one: FigureShow | "flat" | null): one is FigureShow =>
  one !== null && one !== "flat";
