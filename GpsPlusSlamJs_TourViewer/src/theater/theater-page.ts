/**
 * The theater page: draws what the director says and hands it every tap,
 * thumb and event of the browser. It decides nothing but whether a tap was
 * meant for what it hit.
 *
 * Sidecar: `theater-page.ts.md`.
 */

import { startErrorReporting } from "gps-plus-slam-app-framework/utils/sentry-options";
import { createBackSteps } from "./back-steps";
import { createCastPage } from "./cast-page";
import { layersOf } from "./cast-slice";
import { castView } from "./cast-view";
import { createCharacterSheet } from "./character-sheet";
import { onHold } from "./hold-area";
import { createBubble } from "./pin-bubble";
import { bubbleView, nameOf, selectedOf } from "./pin-view";
import { SETTLE_MS } from "./figure-hand";
import { elementIn, setButton, setText, whenChanged } from "./page-elements";
import {
  dockView,
  heldBackView,
  matchOf,
  stripModel,
  takingView,
  textView,
  type Act,
} from "./page-view";
import { createScriptPage } from "./script-page";
import { sheetView } from "./sheet-view";
import { stageColoursOf } from "./stage-colours";
import { createStartPage } from "./start-page";
import { startView } from "./start-view";
import { theaterDevice, type TheaterDevice } from "./theater-device";
import { createTheaterDirector } from "./theater-director";
import type { FlowState } from "./theater-session-slice";
import { createStrip, laneColour } from "./timeline-strip";

// First, so that an error of this page is reported from here on. What a
// report may carry: the framework's `utils/sentry-options.ts.md`.
startErrorReporting({ app: "tour-viewer", prod: import.meta.env.PROD });

/** What a page that goes would cut off. */
const GOES_ON: readonly FlowState[] = ["recording", "saving"];

/** Starts the page in `doc`. `signal` ends what it hears of the window; only
 *  a test needs that. */
export function startTheaterPage(
  doc: Document,
  device: TheaterDevice = theaterDevice(),
  search: string = location.search,
  signal: AbortSignal = new AbortController().signal,
): void {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
    elementIn<T>(doc, selector);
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

  const main = $("#start-page");
  const overlay = $("#ar-overlay");
  const startPage = createStartPage(main, {
    director,
    pictureOf: director.pictureOf,
    start: () => void director.start(overlay),
    onTap,
  });

  const castMain = $("#cast-page");
  const castPage = createCastPage(castMain, {
    editor: director.cast,
    device,
    pictureOf: director.pictureOf,
    start: () => void director.start(overlay),
    writeAgain: () => void director.writeAgain(),
    onTap,
  });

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

  const asks: Parameters<typeof createStrip>[1] = {
    seek: (s, isHeld) => director.seek(s, isHeld),
    select: onTap((takeId: string) => director.select(takeId)),
    pick: onTap((actorId: string) => director.pick(actorId)),
    toggle: onTap(() => director.toggle()),
    playPause: () => director.playPause(),
    goTo: onTap(hand.goTo),
    mute: onTap((actorId: string) => director.mute(actorId)),
    hold: () => director.hold(),
    play: (s) => director.playAt(s),
    speech: director.speech,
  };
  const strip = createStrip(stripBox, asks, director.loudnessOf);
  director.speech.onReplay(strip.showReplay);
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

  const acting = $(".acting");
  if (new URLSearchParams(search).get("script") === "glass") {
    overlay.dataset["script"] = "glass";
  }
  const calm = doc.defaultView?.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  );
  const script = createScriptPage(acting, {
    nameOf: (actorId) =>
      nameOf(director.getState().theater.document.scene, actorId),
    colourOf(actorId) {
      const { actors } = director.getState().theater.document.scene;
      const place = actors.findIndex((actor) => actor.actorId === actorId);
      // One that is not on the stage has no lane, and so no colour.
      return place < 0 ? "currentColor" : laneColour(place);
    },
    tap: onTap(take.tap),
    stop: onTap(take.stop),
    clockS: () => performance.now() / 1000,
    isCalm: () => calm?.matches ?? false,
  });
  const pairs = $(".pairs");
  const drawPairs = whenChanged((match: ReturnType<typeof matchOf>) => {
    pairs.hidden = match === null;
    const rows = (match?.rows ?? []).map(({ atS, at, words }) => {
      const row = doc.createElement("button");
      row.type = "button";
      const second = doc.createElement("b");
      second.textContent = at;
      row.append(second, ` ${words}`);
      row.addEventListener(
        "click",
        onTap(() => director.playAt(atS)),
      );
      return row;
    });
    pairs.replaceChildren(...rows);
    pairs.scrollTop = 0;
  });

  /** The text, while a take is made with it. */
  function drawText(): void {
    const view = textView(director.getState(), take.ranS(), take.hears());
    overlay.toggleAttribute("data-text", view !== null);
    script.render(view);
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
    const { asking, pinAsk, hasSheet, hasMore, sceneId, isTidying } = s.page;
    const { matchingId } = s.page;
    const { cast } = s;
    const about = [
      ...[cast.isOpen, cast.actorId, cast.sheet?.is, cast.busy, cast.isText],
      ...[document.draft?.takeId, session.pickedId, asking],
      ...[selectedId, pinAsk, hasSheet, hasMore, sceneId, isTidying],
      matchingId,
    ];
    overlay.toggleAttribute("data-hand", selectedId !== null);
    drawQuestion({ state: session.state, about });
    const isBefore = session.state === "not-in-ar";
    const wasCast = !castMain.hidden;
    main.hidden = !isBefore || s.cast.isOpen;
    castMain.hidden = !isBefore || !s.cast.isOpen;
    castPage.render(isBefore ? castView(s) : null);
    if (session.state === "not-in-ar") startPage.render(startView(s));
    if (wasCast && !main.hidden) startPage.focusCast();
    drawHeldBack(heldBackView(s));
    drawStrip(stripModel(s));
    drawSheet(sheetView(s));
    drawDock();
    drawHand();
    drawTaking();
    drawText();
    drawPairs(matchOf(s));
  }
  director.subscribe(draw);
  director.onFrame(() => {
    drawDock();
    drawTaking();
    drawText();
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
  if (window !== null) {
    const back = (): void => director.cast.back();
    const steps = createBackSteps(window, back, signal);
    director.subscribe(() => steps.follow(layersOf(director.getState().cast)));
  }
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
