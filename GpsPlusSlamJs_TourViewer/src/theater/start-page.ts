/**
 * Draws the page before and after AR, and hands on what is tapped there: the
 * open scene as a card, the others as tiles, and what comes up from the
 * bottom edge.
 *
 * Sidecar: `start-page.ts.md`.
 */

import {
  elementIn,
  setButton,
  setLine,
  setOffer,
  setText,
  whenChanged,
} from "./page-elements";
import type { Deletes } from "./page-slice";
import { createPictures, drawScene, type PictureOf } from "./scene-picture";
import type { CardView, startView, TileView } from "./start-view";
import type { TheaterDirector } from "./theater-director";

type StartView = ReturnType<typeof startView>;

interface StartPageOptions {
  readonly director: Pick<
    TheaterDirector,
    | "cast"
    | "open"
    | "saveZip"
    | "saveLog"
    | "writeAgain"
    | "ask"
    | "confirm"
    | "toldClearing"
    | "cards"
  >;
  readonly pictureOf: PictureOf;
  /** Goes into AR. */
  readonly start: () => void;
  /** What a tap does, unless it was meant for what stood there before. */
  readonly onTap: (run: () => void) => () => void;
}

/** A scene that a tap opens. */
interface Tile {
  readonly item: HTMLLIElement;
  readonly draw: (view: TileView) => void;
}

/** Where a card goes when another scene is opened is seen. */
const goesAs = (sceneId: string | null): string =>
  sceneId === null ? "none" : `scene-${sceneId}`;

/** Draws into `main` of `theater.html`. */
export function createStartPage(
  main: HTMLElement,
  { director, pictureOf, start, onTap }: StartPageOptions,
): {
  render(view: StartView): void;
  /** Puts the focus on the way to who plays, or on a card without one on that
   *  to a new play. */
  focusCast(): void;
} {
  const doc = main.ownerDocument;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
    elementIn<T>(main, selector);
  const { cards } = director;
  const show = createPictures(pictureOf);
  const hear = (button: HTMLElement, run: () => void): void =>
    button.addEventListener("click", run);
  /** The sheet has gone, and the button below it was not tapped since. */
  let isUncovered = false;

  // ---- the card ----

  const card = $("#card");
  const cardPlay = $("#card-play");
  const dots = $<HTMLButtonElement>("#dots");
  const zip = $<HTMLButtonElement>("#zip");
  const callOff = $<HTMLButtonElement>("#call-off");
  const cast = $<HTMLButtonElement>("#card-cast");

  function focusCast(): void {
    const there = cast.hidden || cast.disabled ? begin : cast;
    there.focus({ preventScroll: true });
  }

  const drawPlay = whenChanged((play: CardView["play"]) =>
    cardPlay.replaceChildren(...drawScene(doc, play, show)),
  );
  const drawNotes = whenChanged((notes: readonly string[]) =>
    $("#card-notes").replaceChildren(
      ...notes.map((note) =>
        Object.assign(doc.createElement("p"), { textContent: note }),
      ),
    ),
  );
  function drawCard(view: CardView): void {
    main.dataset["card"] = view.is;
    card.setAttribute("aria-busy", String(view.is === "opening"));
    card.style.setProperty("view-transition-name", goesAs(view.sceneId));
    setLine($("#card-title"), view.title);
    setLine($("#card-facts"), view.facts);
    setLine($("#card-origin"), view.origin);
    $("#welcome").hidden = view.is !== "welcome";
    $("#taking").hidden = view.is !== "file";
    dots.hidden = view.is !== "scene" && view.is !== "welcome";
    drawPlay(view.play);
    drawNotes(view.notes);
    cast.hidden = view.cast === null;
    if (view.cast !== null) {
      setText(elementIn(cast, "b"), view.cast.label);
      setText(elementIn(cast, "span span"), view.cast.names);
      cast.disabled = view.cast.isDisabled;
    }
    $("#copy").hidden = view.copy === null;
    if (view.copy === null) return;
    setText($("#copy-words"), view.copy.words);
    setButton(zip, view.copy.zip);
  }

  // ---- the tiles ----

  const list = $("#tiles");
  const tiles = new Map<string, Tile>();

  function makeTile(sceneId: string): Tile {
    const item = doc.createElement("li");
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "tile";
    button.style.setProperty("view-transition-name", goesAs(sceneId));
    hear(
      button,
      onTap(() => void cards.open(sceneId)),
    );
    const remove = doc.createElement("button");
    remove.type = "button";
    remove.className = "btn btn--prose";
    remove.textContent = "Delete";
    hear(
      remove,
      onTap(() => cards.askToDelete(sceneId)),
    );
    item.append(button);
    const line = (tag: string, className: string, text: string) =>
      Object.assign(doc.createElement(tag), { className, textContent: text });
    const draw = whenChanged((view: TileView) => {
      button.disabled = remove.disabled = view.isDisabled;
      if (view.deletes === null) remove.remove();
      else {
        remove.setAttribute("aria-label", view.deletes);
        item.append(remove);
      }
      const lines = [
        line("strong", "", view.title),
        line("span", "length", view.length),
        line("span", "dim", view.day),
        ...view.marks.map((mark) => line("span", "mark", mark)),
      ];
      button.replaceChildren(
        ...drawScene(doc, view.play, show),
        ...lines.filter((one) => one.textContent !== ""),
      );
    });
    return { item, draw };
  }
  function drawTiles(views: readonly TileView[]): void {
    const hadFocus = list.contains(doc.activeElement);
    const wanted = new Set(views.map((view) => view.sceneId));
    for (const [sceneId, tile] of tiles) {
      if (wanted.has(sceneId)) continue;
      tile.item.remove();
      tiles.delete(sceneId);
    }
    views.forEach((view, i) => {
      const tile = tiles.get(view.sceneId) ?? makeTile(view.sceneId);
      tiles.set(view.sceneId, tile);
      tile.draw(view);
      if (list.children[i] !== tile.item) {
        list.insertBefore(tile.item, list.children[i] ?? null);
      }
    });
    // The one that was tapped is the card now.
    if (hadFocus && !list.contains(doc.activeElement)) {
      card.focus({ preventScroll: true });
    }
  }

  // ---- from the bottom edge ----

  const dialog = $<HTMLDialogElement>("#from-below");
  const more = $("#more");
  const question = $("#question");
  const name = $<HTMLInputElement>("#name");
  const deletes: Readonly<Record<Deletes, HTMLButtonElement>> = {
    bin: $("#delete-bin"),
    lost: $("#delete-lost"),
    scene: $("#delete-scene"),
  };
  let shown: StartView | null = null;

  /** Puts away what is up, unless something in it still runs. */
  function putAway(): void {
    if (shown === null) return;
    if (shown.question !== null) director.ask(null);
    else if (shown.more !== null) cards.more(false);
  }
  function drawMore(shownView: StartView) {
    const { more: view, zipNote, deletes: offers, log } = shownView;
    more.hidden = view === null;
    if (view === null) return;
    setText($("#more-title"), view.title);
    // A finger may be in it: what it wrote is not written again.
    if (name.value !== view.name) name.value = view.name;
    name.placeholder = view.unnamed;
    setText($("#zip-note"), zipNote);
    setLine($("#crop-note"), shownView.cropNote);
    $("#in-copy").hidden = zipNote === "";
    for (const asks of ["bin", "lost", "scene"] as const) {
      const offer = offers.find((one) => one.asks === asks) ?? null;
      setOffer(deletes[asks], offer);
    }
    setButton($("#log"), log);
  }
  function drawQuestion({ question: view }: StartView): void {
    question.hidden = view === null;
    setText($("#question-title"), view?.title ?? "");
    setText($("#question-text"), view?.text ?? "");
    setLine($("#question-copied"), view?.copied ?? "");
    setOffer($("#question-zip"), view?.zip ?? null);
    setOffer($("#question-yes"), view?.yes ?? null);
    setOffer($("#question-no"), view?.no ?? null);
  }
  function drawBelow(view: StartView): void {
    const [hadMore, hadQuestion] = [!more.hidden, !question.hidden];
    drawMore(view);
    drawQuestion(view);
    $("#more-close").hidden = view.more === null;
    const answer = $("#answer");
    setLine(answer, view.isSaid ? view.text : "");
    answer.className = view.isBad ? "bad" : "";
    const up = view.question ? question : view.more ? more : null;
    if (up === null) {
      if (!dialog.open) return;
      isUncovered = true;
      dialog.close();
      // They are gone while another scene opens.
      (dots.hidden ? card : dots).focus({ preventScroll: true });
      return;
    }
    dialog.setAttribute("aria-labelledby", `${up.id}-title`);
    if (!dialog.open) dialog.showModal();
    // No field: a keyboard would cover what is to be read.
    const isNew = up === question ? !hadQuestion : !hadMore;
    if (!isNew) return;
    up.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }

  // ---- all of it ----

  const begin = $<HTMLButtonElement>("#begin");
  const openFile = $<HTMLButtonElement>("#open-file");
  const file = $<HTMLInputElement>("#file");
  const startButton = $<HTMLButtonElement>("#start");
  const status = $("#status");
  const logNow = $<HTMLButtonElement>("#log-now");
  const others = $("#others");
  const writeAgain = $<HTMLButtonElement>("#trouble button");
  const listAgain = $<HTMLButtonElement>("#unlisted button");

  function paint(view: StartView): void {
    const hadFocus = doc.activeElement === card;
    setText(status, view.text);
    status.className = view.isBad ? "bad" : "";
    // What only says how things are is seen on the card.
    status.toggleAttribute("data-unseen", !view.isSaid);
    setOffer(logNow, view.wantsLog ? view.log : null);
    setOffer(writeAgain, view.trouble?.again ?? null);
    $("#trouble").hidden = view.trouble === null;
    setText($("#trouble p"), view.trouble?.text ?? "");
    drawCard(view.card);
    $("#clearing").hidden = !view.mayBeCleared;
    drawTiles(view.others);
    elementIn(others, "h2").hidden = view.others.length === 0;
    $("#unlisted").hidden = view.unlisted === null;
    setText($("#unlisted p"), view.unlisted?.text ?? "");
    setOffer(listAgain, view.unlisted?.again ?? null);
    others.inert = view.card.is === "file";
    setButton(begin, view.begin);
    setButton(openFile, view.openFile);
    setOffer(callOff, view.callOff);
    setButton(startButton, view.start);
    setLine($("#hint"), view.hint);
    drawBelow(view);
    // Greeting somebody it is no box and can have no focus.
    if (hadFocus && view.card.is === "welcome") {
      dots.focus({ preventScroll: true });
    }
  }

  const placeOf = ({ card: { is, sceneId } }: StartView): string =>
    is === "file" ? is : String(sceneId);
  /** A change is on its way to the screen: it takes the last view then. */
  let isMoving = false;

  function paintShown(): void {
    if (shown !== null) paint(shown);
  }
  /** Another scene is on the card: the page is seen going there. */
  function move(): void {
    const top = (): void => {
      paintShown();
      for (const box of [doc.documentElement, $("#now")]) box.scrollTop = 0;
    };
    const isCalm =
      typeof doc.startViewTransition !== "function" ||
      doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (isCalm) return top();
    isMoving = true;
    // The next one may cut it short: that is no error.
    doc
      .startViewTransition(() => {
        isMoving = false;
        top();
      })
      .ready.catch(() => undefined);
  }

  const render = whenChanged((view: StartView) => {
    const from = shown;
    shown = view;
    if (isMoving) return;
    const isOther = from !== null && placeOf(from) !== placeOf(view);
    if (isOther && placeOf(view) !== "null") move();
    else paint(view);
  });

  const toTheMainThing = (): void => {
    isUncovered = false;
    if (shown?.does === "retry") void director.open();
    else start();
  };
  // It lies right under the buttons that put the sheet away.
  hear(startButton, () => {
    if (isUncovered) onTap(toTheMainThing)();
    else toTheMainThing();
  });
  for (const button of [zip, $("#question-zip")]) {
    hear(button, () => void director.saveZip());
  }
  for (const button of [logNow, $("#log")]) {
    hear(button, () => void director.saveLog());
  }
  hear(listAgain, () => void cards.refresh());
  hear(writeAgain, () => void director.writeAgain());
  hear($("#clearing button"), () => director.toldClearing());
  hear(
    dots,
    onTap(() => cards.more(true)),
  );
  hear($("#more-close"), onTap(putAway));
  hear(callOff, () => cards.callOff());
  hear(
    begin,
    onTap(() => void director.cast.begin()),
  );
  hear(
    cast,
    onTap(() => {
      cards.keepName();
      director.cast.open();
    }),
  );
  hear(openFile, () => file.click());
  file.addEventListener("change", () => {
    const [chosen] = file.files ?? [];
    // So that the same file can be chosen again.
    file.value = "";
    if (chosen !== undefined) void cards.openFile(chosen);
  });

  for (const asks of ["bin", "lost", "scene"] as const) {
    hear(
      deletes[asks],
      onTap(() => director.ask(asks)),
    );
  }
  hear(
    $("#question-yes"),
    onTap(() => void director.confirm()),
  );
  hear($("#question-no"), onTap(putAway));

  name.addEventListener("input", () => cards.write(name.value));
  name.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // It stays as it was, and only that.
    event.preventDefault();
    cards.write(null);
  });
  $("#naming").addEventListener("submit", (event) => {
    event.preventDefault();
    putAway();
  });

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    putAway();
  });
  // A browser may close it without asking.
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    putAway();
    if (shown?.question || shown?.more) paintShown();
  });
  dialog.addEventListener("click", (event) => {
    // Its own edge belongs to it as well.
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const isInX = event.clientX > left && event.clientX < right;
    const isInY = event.clientY > top && event.clientY < bottom;
    if (event.target === dialog && !(isInX && isInY)) onTap(putAway)();
  });

  return { render, focusCast };
}
