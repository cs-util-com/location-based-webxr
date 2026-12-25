/**
 * The theater page: draws what the director says and hands it every tap,
 * thumb and event of the browser. It decides nothing but whether a tap was
 * meant for what it hit.
 *
 * Sidecar: `theater-page.ts.md`.
 */

import { startErrorReporting } from "gps-plus-slam-app-framework/utils/sentry-options";
import { createCharacterSheet } from "./character-sheet";
import { onHold } from "./hold-area";
import { createBubble } from "./pin-bubble";
import { bubbleView, selectedOf } from "./pin-view";
import { SETTLE_MS } from "./figure-hand";
import type { Deletes } from "./page-slice";
import {
  dockView,
  heldBackView,
  startView,
  stripModel,
  takingView,
  type Act,
  type StartButton,
} from "./page-view";
import { sheetView } from "./sheet-view";
import { stageColoursOf } from "./stage-colours";
import { theaterDevice, type TheaterDevice } from "./theater-device";
import { createTheaterDirector } from "./theater-director";
import type { FlowState } from "./theater-session-slice";
import { createStrip } from "./timeline-strip";

// First, so that an error of this page is reported from here on. What a
// report may carry: the framework's `utils/sentry-options.ts.md`.
startErrorReporting({ app: "tour-viewer", prod: import.meta.env.PROD });

/** What a page that goes would cut off. */
const GOES_ON: readonly FlowState[] = ["recording", "saving"];

function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function setButton(
  button: HTMLButtonElement,
  { label, isBusy, isDisabled }: StartButton,
): void {
  setText(button, label);
  button.disabled = isDisabled;
  button.setAttribute("aria-busy", String(isBusy));
}

/** Runs `draw` with a value only when it is another one than the last. */
function whenChanged<T>(draw: (value: T) => void): (value: T) => void {
  let last: string | undefined;
  return (value) => {
    const key = JSON.stringify(value);
    if (key === last) return;
    last = key;
    draw(value);
  };
}

/** Starts the page in `doc`. `signal` ends what it hears of the window; only
 *  a test needs that. */
export function startTheaterPage(
  doc: Document,
  device: TheaterDevice = theaterDevice(),
  search: string = location.search,
  signal: AbortSignal = new AbortController().signal,
): void {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
    const element = doc.querySelector<T>(selector);
    if (element === null) throw new Error(`the page has no ${selector}`);
    return element;
  };
  // Read once: who changes them later changes the page and not the stage.
  const colours = stageColoursOf(getComputedStyle(doc.documentElement));
  const director = createTheaterDirector(device, search, colours);
  const { take, hand, room } = director;
  const flow = () => director.getState().theater.session.state;

  let changedAtMs = -Infinity;
  const isMeant = (): boolean => performance.now() - changedAtMs >= SETTLE_MS;
  /** What a tap does, unless it was meant for what stood there before. */
  const onTap =
    <A extends unknown[]>(run: (...args: A) => void) =>
    (...args: A): void => {
      if (isMeant()) run(...args);
    };

  // ---- before and after AR ----

  const startPage = $("#start-page");
  const start = $<HTMLButtonElement>("#start");
  const status = $("#status");
  const trouble = $("#trouble");
  const writeAgain = $<HTMLButtonElement>("#trouble button");
  const zip = $<HTMLButtonElement>("#zip");
  const deletes: Readonly<Record<Deletes, HTMLButtonElement>> = {
    bin: $("#delete-bin"),
    lost: $("#delete-lost"),
    scene: $("#delete-scene"),
  };
  const zipPart = $("#zip-part");
  const files = $("#start-page summary");
  const question = $("#question");
  const answer = $("#question-answer");
  const saveFirst = $<HTMLButtonElement>("#question-zip");
  const yes = $<HTMLButtonElement>("#question-yes");
  const no = $<HTMLButtonElement>("#question-no");
  const log = $<HTMLButtonElement>("#log");
  const overlay = $("#ar-overlay");

  const drawStart = whenChanged((view: ReturnType<typeof startView>) => {
    setText(status, view.text);
    status.className = view.isBad ? "bad" : "";
    setButton(start, view.start);
    setButton(zip, view.zip);
    setText($("#zip-note"), view.zipNote);
    setButton(log, view.log);
    trouble.hidden = view.trouble === null;
    setText($("#trouble p"), view.trouble?.text ?? "");
    if (view.trouble !== null) setButton(writeAgain, view.trouble.again);
    drawDeletes(view);
  });

  /** The buttons that ask, or the question in their place. */
  function drawDeletes(view: ReturnType<typeof startView>): void {
    for (const button of Object.values(deletes)) button.hidden = true;
    for (const { asks, ...button } of view.deletes) {
      deletes[asks].hidden = false;
      setButton(deletes[asks], button);
    }
    const { question: asked } = view;
    const wasOpen = !question.hidden;
    question.hidden = asked === null;
    // The question offers the same file itself.
    zipPart.hidden = asked !== null;
    if (asked === null) {
      // Back to where it was asked.
      if (wasOpen) files.focus();
      return;
    }
    setText($("#question-text"), asked.text);
    setText(answer, asked.answer);
    answer.className = asked.isBad ? "bad" : "";
    saveFirst.hidden = asked.zip === null;
    if (asked.zip !== null) setButton(saveFirst, asked.zip);
    setButton(yes, asked.yes);
    setButton(no, asked.no);
    if (!wasOpen) question.focus();
  }

  start.addEventListener("click", () => {
    if (startView(director.getState()).does === "retry") void director.open();
    else void director.start(overlay);
  });
  for (const button of [zip, saveFirst]) {
    button.addEventListener("click", () => void director.saveZip());
  }
  log.addEventListener("click", () => void director.saveLog());
  writeAgain.addEventListener("click", () => void director.writeAgain());

  for (const asks of ["bin", "lost", "scene"] as const) {
    deletes[asks].addEventListener(
      "click",
      onTap(() => director.ask(asks)),
    );
  }
  yes.addEventListener(
    "click",
    onTap(() => void director.confirm()),
  );
  no.addEventListener(
    "click",
    onTap(() => director.ask(null)),
  );

  // ---- in AR ----

  const dockText = $(".dock p");
  const actsBox = $(".acts");
  const stripBox = $(".strip");
  const zone = $<HTMLButtonElement>(".zone");
  const count = $(".count");
  const rec = $(".rec");
  const heldBack = $(".held-back");
  const heldBackAgain = $<HTMLButtonElement>(".held-back button");
  const deck = $(".deck");
  const bubbleBox = $(".bubble");
  const badge = $(".badge");

  /** The thumb was lifted too early. */
  let hasLetGo = false;

  const strip = createStrip(stripBox, {
    seek: (s) => director.seek(s),
    select: onTap((takeId: string) => director.select(takeId)),
    pick: onTap((actorId: string) => director.pick(actorId)),
    toggle: onTap(() => director.toggle()),
    playPause: () => director.playPause(),
    goTo: onTap(hand.goTo),
  });
  const roomBox = $(".room");
  signal.addEventListener("abort", room.listen(roomBox));
  // A finger that rests there asks the browser for its menu, and one that taps
  // anywhere is a tap in AR, too: neither is meant.
  roomBox.addEventListener("contextmenu", (e) => e.preventDefault());
  overlay.addEventListener("beforexrselect", (e) => e.preventDefault());
  const bubble = createBubble(bubbleBox, {
    ...hand,
    pinHere: onTap(hand.pinHere),
    ask: onTap(hand.ask),
    lookAt: onTap(hand.lookAt),
    remove: onTap(hand.remove),
  });

  const sheet = createCharacterSheet($(".sheet"), {
    ...director.sheet,
    close: onTap(director.sheet.close),
    undo: onTap(() => director.act("undo")),
    redo: onTap(() => director.act("redo")),
  });
  const drawSheet = whenChanged((view: ReturnType<typeof sheetView>) => {
    overlay.toggleAttribute("data-sheet", view !== null);
    sheet.render(view);
  });

  heldBackAgain.addEventListener("click", () => void director.writeAgain());
  const drawHeldBack = whenChanged((view: ReturnType<typeof heldBackView>) => {
    heldBack.hidden = view === null;
    setText($(".held-back p"), view?.text ?? "");
    const again = view?.again ?? null;
    heldBackAgain.hidden = again === null;
    if (again !== null) setButton(heldBackAgain, again);
  });

  function buttonOf({ id, label, look, isBusy, isDisabled }: Act): HTMLElement {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = `btn btn--prose ${look}`.trimEnd();
    button.classList.toggle("btn--accent", look.startsWith("main"));
    setButton(button, { label, isBusy, isDisabled });
    button.addEventListener(
      "click",
      onTap(() => director.act(id)),
    );
    return button;
  }
  // The words follow the play head; the buttons must not be made anew under a
  // finger.
  const drawActs = whenChanged((acts: readonly Act[]) =>
    actsBox.replaceChildren(...acts.map(buttonOf)),
  );
  function drawDock(): void {
    const view = dockView(
      director.getState(),
      director.headS(),
      director.isPlaying(),
    );
    setText(dockText, view.text);
    dockText.className = view.isBad ? "bad" : "";
    drawActs(view.acts);
  }

  /** What goes with the figure at hand: the bubble at the play head, and its
   *  name or the value that changes. */
  function drawHand(): void {
    const s = director.getState();
    bubble.render(bubbleView(s, director.headS(), director.isPlaying()));
    // Only the room and the strip are seen then. All keeps its place, so that
    // nothing moves under the fingers.
    deck.classList.toggle("away", hand.isHeld());
    if (!bubbleBox.hidden) bubble.place(strip.headX());
    const tag = room.tag();
    badge.hidden = tag === null;
    if (tag === null) return;
    setText(badge, tag.text);
    badge.style.setProperty("--x", `${tag.at.x}px`);
    badge.style.setProperty("--y", `${tag.at.y}px`);
  }

  /** Another state, take or pick: another question to answer. */
  const drawQuestion = whenChanged(
    ({ state }: { state: string; about: unknown }) => {
      changedAtMs = performance.now();
      hasLetGo = false;
      overlay.dataset["flow"] = state;
      startPage.hidden = state !== "not-in-ar";
      overlay.hidden = state === "not-in-ar";
      stripBox.hidden = state === "placing";
    },
  );
  const drawStrip = whenChanged((model: ReturnType<typeof stripModel>) =>
    strip.render(model),
  );

  /** Fills the two parts of `box`, or hides it. */
  function fill(box: Element, parts: readonly [string, string] | null): void {
    box.toggleAttribute("hidden", parts === null);
    if (parts === null) return;
    parts.forEach((text, i) => setText(box.children[i]!, text));
  }

  /** Over the picture of the camera, while a take is made. */
  function drawTaking(): void {
    const view = takingView(director.getState(), take.leftS(), take.ranS());
    const { count: counted, running, thumb } = view;
    fill(count, counted && [counted.big, counted.words]);
    fill(rec, running && [running.name, running.time]);
    zone.hidden = thumb === null;
    zone.classList.toggle("counting", counted !== null);
    const words = hasLetGo ? "Keep holding to end" : (thumb ?? "");
    setText(zone.lastElementChild!, words);
    zone.style.setProperty("--held", String(take.held()));
  }

  function draw(): void {
    const s = director.getState();
    const { document, session } = s.theater;
    const selectedId = selectedOf(s);
    const { asking, pinAsk, hasSheet } = s.page;
    const about = [
      ...[document.draft?.takeId, session.pickedId, asking],
      ...[selectedId, pinAsk, hasSheet],
    ];
    overlay.toggleAttribute("data-hand", selectedId !== null);
    drawQuestion({ state: session.state, about });
    drawStart(startView(s));
    drawHeldBack(heldBackView(s));
    drawStrip(stripModel(s));
    drawSheet(sheetView(s));
    drawDock();
    drawHand();
    drawTaking();
  }
  director.subscribe(draw);
  director.onFrame(() => {
    drawDock();
    drawTaking();
    strip.frame(director.headS(), director.isPlaying());
    drawHand();
  });

  // Every touch ends with a click, that of a hold on a take, too.
  zone.addEventListener(
    "click",
    onTap(() => take.cancel()),
  );
  // Ending a take is a hold and no tap: nothing to settle.
  onHold(
    zone,
    () => take.press(),
    () => {
      take.release();
      hasLetGo = flow() === "recording";
    },
  );

  // ---- the browser ----

  doc.addEventListener(
    "visibilitychange",
    () => {
      if (doc.visibilityState === "hidden") director.left();
      else director.returned();
    },
    { signal },
  );
  const { defaultView: window } = doc;
  window?.addEventListener("pagehide", () => director.left(), { signal });
  window?.addEventListener(
    "beforeunload",
    (event) => {
      // A take that runs would end here, and what could not be written, or
      // is on its way to the disk, exists only here.
      const isHeld = director.getState().page.trouble !== null;
      const isCutOff = director.isWriting() || GOES_ON.includes(flow());
      if (isHeld || isCutOff) event.preventDefault();
    },
    { signal },
  );
  window?.addEventListener(
    "error",
    (event) => director.broken("window", event.error),
    { signal },
  );
  window?.addEventListener(
    "unhandledrejection",
    (event) => director.broken("promise", event.reason),
    { signal },
  );

  draw();
  void director.open();
}
