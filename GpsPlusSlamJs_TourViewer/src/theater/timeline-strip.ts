/**
 * The strip at the bottom edge: draws lanes, blocks and the play head, and
 * says what a finger meant. It decides nothing.
 *
 * Sidecar: `timeline-strip.ts.md`.
 */

import { SAME_MOMENT_S, type NewTake } from "../theater-document";
import { called } from "./actor-words";
import { sceneSecond, takeSecond, takeSecondAfter } from "./clip-time";
import type { ShortPause } from "./pause-tidy";
import { restAt } from "./rest-motion";
import { soundShape } from "./sound-shape";
import type { Replay, SeenPlay, SpeechEditor } from "./speech-editor";
import type { EditedTake, SpeechId } from "./speech-lanes";
import {
  isSameSpeech,
  speechIn,
  spotWords,
  type SpeechSpot,
} from "./speech-spots";
import { createStripCamera } from "./strip-camera";
import { listenToFingers, type Target } from "./strip-fingers";
import { createOverview } from "./strip-overview";
import { createPauseMarks } from "./strip-pauses";
import {
  createSpeechLayer,
  drawing,
  type DrawnLane,
  type HeldSpot,
} from "./strip-speeches";
import { targetAt } from "./strip-targets";
import { clock, endOf, sceneLengthS, snap, stripLengthS } from "./timeline";

/** A finger that moved less than this is a tap, px. */
const TAP_PX = 8;
/** Where lanes are high enough for a sound and a finger. */
const hasRoom = (look: StripModel["look"]): boolean =>
  look === "open" || look === "desk";
/** There are takes to be seen in it, in a view of their own. */
const isTimedIn = ({ look, blocks }: StripModel): boolean =>
  hasRoom(look) && blocks.length > 0;
const HINT = "Drag a speech to move it. Tap it to crop.";
const NEAREST: ScrollIntoViewOptions = { block: "nearest" };
/** A shorter block has no room for words. */
const WORDS_FROM_S = 3;

/** A speaker; its waves are seen while it is on, the cross while it is not. */
const SPEAKER =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="body" d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path class="on" d="M15 9a4.2 4.2 0 0 1 0 6M17.6 6.4a8 8 0 0 1 0 11.2"/><path class="off" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>';

/** So many colours for lanes has the style sheet, `--theater-lane-1` and on. */
export const LANE_COLOURS = 6;

/** The colour of the lane in this place, 0-based, as a value for CSS. */
export const laneColour = (place: number): string =>
  `var(--theater-lane-${(place % LANE_COLOURS) + 1})`;

interface StripLane {
  readonly actorId: string;
  readonly name: string;
  /** Its place among all who are in the scene, seen or not, from 0. */
  readonly n: number;
  /** It has a take. */
  readonly isUsed: boolean;
  /** What a tap on its name does. */
  readonly tap: "add" | "play" | "select";
  /** It is the one who is played, or whose figure is at hand. */
  readonly isNow: boolean;
  /** Its voice is silent. */
  readonly isMuted: boolean;
}

interface StripBlock {
  readonly take: Pick<
    NewTake,
    "takeId" | "actorId" | "startS" | "lengthS" | "fromS" | "pauses"
  >;
  /** `draft`: waits for its decision. `fades`: the new take would replace
   *  it. */
  readonly look: "" | "draft" | "fades" | "picked";
  /** Its files are gone: it cannot be played. */
  readonly isMissing: boolean;
  /** Its recording was read: how loud it is can be asked for. */
  readonly hasSound: boolean;
}

/** A pin on its take. */
export interface StripDot {
  readonly actorId: string;
  /** The take it is seen on. */
  readonly takeId: string;
  /** Its number within its actor. */
  readonly n: number;
  readonly sceneS: number;
  /** Its figure is the one that can be changed now. */
  readonly isPicked: boolean;
}

export interface StripModel {
  /** `still`: thin and not to be touched. `line`: during a take. `desk`:
   *  where no tap takes a take or a character at hand: below an open sheet, or
   *  while tidied pauses are shown. */
  readonly look: "thin" | "still" | "open" | "line" | "desk";
  readonly lanes: readonly StripLane[];
  readonly blocks: readonly StripBlock[];
  /** Seen while the takes are open. */
  readonly dots: readonly StripDot[];
  /** The take that is recorded: it grows with the play head. */
  readonly live: { readonly actorId: string; readonly startS: number } | null;
  /** Whether a tap opens or closes the takes. */
  readonly canOpen: boolean;
  /** Whether speeches may be moved and cropped now. */
  readonly canEdit: boolean;
  /** The pauses that are shown shorter than they are; `null` for none. */
  readonly tidied: readonly ShortPause[] | null;
}

/** What a finger can ask for. */
interface StripAsks {
  /** `isHeld`: the finger is still on its way, and lifts later. */
  readonly seek: (s: number, isHeld?: boolean) => void;
  readonly select: (takeId: string) => void;
  readonly pick: (actorId: string) => void;
  readonly toggle: () => void;
  readonly playPause: () => void;
  readonly goTo: (dot: StripDot) => void;
  readonly mute: (actorId: string) => void;
  /** Stands still for a finger; gives whether it played. */
  readonly hold: () => boolean;
  /** Plays from exactly this second. */
  readonly play: (s: number) => void;
  readonly speech: Pick<
    SpeechEditor,
    "play" | "grab" | "pull" | "drop" | "letBe" | "listen" | "meant"
  >;
}

/** How loud a take is at each second of it, 0 to 1. The same function each
 *  time it is asked for; `null` while nobody knows. */
type LoudnessOf = (takeId: string) => ((t: number) => number) | null;

export interface Strip {
  render(model: StripModel): void;
  /** Every frame: puts everything where it belongs at the scene's second. */
  frame(headS: number, isPlaying: boolean): void;
  /** Where the play head was in the last frame, or the end of the lanes that
   *  is nearest to it, px from the left edge of the page. */
  headX(): number;
  /** This place is played now: it comes into sight. */
  readonly showReplay: (replay: Replay) => void;
}

function button(
  words: string,
  label: string,
  run: (e: MouseEvent) => void,
): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = words;
  b.setAttribute("aria-label", label);
  b.addEventListener("click", run);
  return b;
}

function div(className: string, ...children: HTMLElement[]): HTMLElement {
  const d = document.createElement("div");
  d.className = className;
  d.append(...children);
  return d;
}

/** One button plays and pauses, and says which. */
function sign(play: HTMLButtonElement, isPlaying: boolean): void {
  const shown = isPlaying ? "❚❚" : "▶";
  if (play.textContent === shown) return;
  play.textContent = shown;
  play.setAttribute("aria-label", isPlaying ? "Pause" : "Play the scene");
}

/** What the strip is made of, and what has to be moved in each frame. */
interface Drawn {
  readonly model: StripModel;
  /** `null`: the block of the take that is recorded. */
  readonly placed: readonly {
    readonly block: HTMLElement;
    readonly take: StripBlock["take"] | null;
  }[];
  /** With the lanes of an open strip. */
  readonly lanes: readonly DrawnLane[];
  readonly dots: readonly {
    readonly dot: StripDot;
    readonly shown: HTMLElement;
  }[];
  readonly over: HTMLElement;
  readonly head: HTMLElement;
  readonly headText: HTMLElement;
  readonly play: HTMLButtonElement;
  readonly toggle: HTMLButtonElement;
}

export function createStrip(
  root: HTMLElement,
  on: StripAsks,
  loudnessOf: LoudnessOf = () => null,
): Strip {
  let drawn: Drawn | null = null;
  /** What was worked out of each recording: its shape for the part of it that
   *  played last. */
  const shapes = new WeakMap<
    (t: number) => number,
    { readonly of: readonly unknown[] } & ReturnType<typeof soundShape>
  >();
  // ---- the open strip: a view of its own ----

  const isCalm = (): boolean =>
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const camera = createStripCamera(isCalm);
  const { speech } = on;
  /** The lanes have speeches, a view and an overview. */
  const isTimed = (): boolean => drawn !== null && isTimedIn(drawn.model);
  /** The speech with handles. */
  let picked: SpeechId | null = null;
  /** Nobody else comes along when that one is moved. */
  let isAlone = false;
  /** Another one has handles, or none: it moves with all that follow. */
  function pick(next: SpeechId | null): void {
    const isSame = next !== null && picked !== null;
    if (!isSame || !isSameSpeech(picked!, next)) isAlone = false;
    picked = next;
  }
  let held: HeldSpot | null = null;
  /** The place that was changed or listened to last. */
  let spot: SpeechSpot | null = null;
  /** It played when a finger came, and goes on when that leaves. */
  let resumes = false;
  const isAnyDown = (): boolean => fingers.isDown() || overview.isDown();

  function holdOn(): void {
    resumes = on.hold() || resumes;
  }
  /** Plays on if it did; `isTaken`: the phone took the finger away. */
  function rest(isTaken: boolean): void {
    const goesOn = resumes && !isTaken;
    resumes = false;
    if (goesOn) on.play(drawnHeadS);
  }
  /** The play head goes to `s`, and plays on from there if it did. */
  function goTo(s: number): void {
    const goesOn = resumes;
    resumes = false;
    if (!goesOn) return on.seek(s);
    camera.follow();
    on.play(s);
  }
  function playFrom(s: number): void {
    resumes = false;
    camera.follow();
    on.play(s);
  }

  function grab(next: SpeechSpot): boolean {
    // One that is taken by its grip was not chosen before.
    if (picked === null || !isSameSpeech(picked, next)) isAlone = false;
    const moves = drawn!.model.canEdit ? speech.grab(next, isAlone) : null;
    if (moves === null) return false;
    resumes = false;
    held = { spot: next, moves, pulled: null };
    return true;
  }
  function pull(byS: number, near: number): void {
    if (held === null) return;
    const pulled = speech.pull(byS, near);
    if (pulled === null) {
      held = null;
      return;
    }
    const was = held.pulled;
    const isFelt =
      (pulled.isNatural && !was?.isNatural) ||
      (pulled.isStopped && !was?.isStopped);
    if (isFelt) navigator.vibrate?.(8);
    held = { ...held, pulled };
  }
  function drop(): void {
    held = null;
    speech.drop();
  }
  function letBe(): void {
    held = null;
    speech.letBe();
  }
  const layer = createSpeechLayer(camera, loudnessOf, (id, byS) => {
    if (isAnyDown() || !grab(id)) return;
    pull(byS, 0);
    drop();
  });
  const pauseMarks = createPauseMarks(camera);
  const overview = createOverview(camera, {
    down: holdOn,
    play(s) {
      pick(null);
      playFrom(s);
    },
    rest,
    isBusy: () => fingers.isDown(),
  });
  const says = button("", "Play this place again", () => {
    if (spot !== null) speech.listen(spot);
  });
  says.className = "says";
  const saysNumber = document.createElement("b");
  const saysWords = document.createElement("span");
  says.append(saysNumber, saysWords);
  // Not while a finger holds the speech: it would jump away from it.
  const along = button("", "Only this character", () => {
    if (held === null) isAlone = !isAlone;
    drawAlong();
  });
  along.className = "along";
  along.setAttribute("role", "switch");
  const alongWords = document.createElement("span");
  along.append(document.createElement("i"), alongWords);
  /** Who comes along, in words, where that is asked. */
  function drawAlong(): void {
    const isAsked = drawn!.model.canEdit && (picked ?? held) !== null;
    along.hidden = !isAsked;
    time.hidden = isAsked;
    along.setAttribute("aria-checked", String(isAlone));
    setText(alongWords, isAlone ? "Only this character" : "Everyone after it");
  }
  const whole = button("Whole play", "Whole play", () => camera.toggleWhole());
  whole.className = "whole";

  let shownS = stripLengthS(0);
  let drawnHeadS = 0;
  let down: { readonly x: number } | null = null;
  /** The finger has moved so far that it is no tap. */
  let isDragged = false;

  function timeAt(clientX: number, isExact = false): number {
    const { over, model } = drawn!;
    const { left, width } = over.getBoundingClientRect();
    if (isTimed()) return timedAt(clientX - left, isExact);
    const part = Math.min(1, Math.max(0, (clientX - left) / width));
    if (isExact) return part * shownS;
    return snap(
      model.blocks.map((b) => b.take),
      part * shownS,
      (TAP_PX / width) * shownS,
      model.dots.map((dot) => dot.sceneS),
    );
  }

  /** The same in the view of an open strip, `x` px from its left end. */
  function timedAt(x: number, isExact = false): number {
    const s = camera.s(x);
    if (isExact) return s;
    const { takes } = speech.play();
    const pins = drawn!.model.dots.map((dot) => dot.sceneS);
    return snap(takes, s, TAP_PX / camera.view().perS, pins);
  }

  /** The sound of `take`, worked out once. */
  function soundOf(take: StripBlock["take"]): SVGSVGElement | null {
    const { takeId, lengthS, fromS, pauses } = take;
    const loudnessAt = loudnessOf(takeId);
    if (loudnessAt === null) return null;
    const of = [lengthS, fromS, pauses];
    let shape = shapes.get(loudnessAt);
    if (shape === undefined || of.some((v, i) => v !== shape!.of[i])) {
      const heardAt = (s: number): number => {
        const t = takeSecondAfter(take, s);
        // Of a word that was cropped nothing is heard.
        return restAt(pauses, t) === null ? loudnessAt(t) : 0;
      };
      shape = { of, ...soundShape(heardAt, lengthS) };
      shapes.set(loudnessAt, shape);
    }
    return drawing(shape.path, shape.width);
  }

  const isAt = (dot: StripDot): boolean =>
    Math.abs(dot.sceneS - drawnHeadS) < SAME_MOMENT_S;

  /** `hit` or the one of its lane that is nearer to the finger: they may
   *  overlap. A second tap means the take below. */
  function tapDot(hit: StripDot, tappedS: number | null): void {
    const farS = (dot: StripDot) => Math.abs(dot.sceneS - (tappedS ?? 0));
    const dot = drawn!.dots
      .map((one) => one.dot)
      .filter(({ actorId }) => tappedS !== null && actorId === hit.actorId)
      .reduce((a, b) => (farS(b) < farS(a) ? b : a), hit);
    resumes = false;
    if (dot.isPicked && isAt(dot)) on.select(dot.takeId);
    else on.goTo(dot);
  }

  function dotOf(dot: StripDot, name: string): HTMLElement {
    const { n, sceneS } = dot;
    const label = `Pin ${n} of ${called(name)}, ${clock(sceneS)}`;
    // A finger is heard by the lanes, which know of the pins around it.
    const shown = button(String(n), label, () => undefined);
    shown.className = dot.isPicked ? "pin picked" : "pin";
    return shown;
  }

  /** Where a finger that drags has put the play head. */
  let heldS: number | null = null;
  /** Holds the finger, so it stays on the page all the time: taken out of it,
   *  even to be put back at once, it would never hear where that is lifted. */
  const area = div("lanes");
  function touch(): void {
    area.addEventListener("pointerdown", (e) => {
      if (isTimed()) return;
      down = { x: e.clientX };
      isDragged = false;
      heldS = null;
    });
    area.addEventListener("pointermove", (e) => {
      if (down === null) return;
      if (!isDragged && Math.abs(e.clientX - down.x) < TAP_PX) return;
      isDragged = true;
      // From here on the finger moves the play head, whatever it is over,
      // and its end is no click on a block.
      area.setPointerCapture(e.pointerId);
      heldS = timeAt(e.clientX);
      on.seek(heldS, true);
    });
    area.addEventListener("click", (e) => {
      if (isTimed()) return clicked(e);
      if (isDragged || (e.target as Element).closest("button, .name")) return;
      const { look, canOpen } = drawn!.model;
      if (look === "thin" && canOpen) on.toggle();
      else on.seek(timeAt(e.clientX));
    });
    for (const end of ["pointerup", "pointercancel"]) {
      area.addEventListener(end, () => {
        down = null;
        if (heldS !== null) on.seek(heldS);
        heldS = null;
      });
    }
  }
  touch();

  const xOf = (e: MouseEvent): number =>
    e.clientX - drawn!.over.getBoundingClientRect().left;
  function targetOf(e: MouseEvent): Target {
    const met = e.target as Element;
    if (met.closest(".ruler")) return { is: "ruler" };
    const pin = met.closest(".pin");
    const n = drawn!.dots.findIndex((dot) => dot.shown === pin);
    if (n >= 0) return { is: "pin", n };
    if (met.closest(".mute, .name, .along")) return { is: "button" };
    const row = met.closest(".lane");
    const { actorId } =
      drawn!.lanes.find((one) => row?.contains(one.run)) ?? {};
    const lane = speech.play().lanes.find((one) => one.actorId === actorId);
    return targetAt(lane, picked, camera.view(), xOf(e));
  }
  const fingers = listenToFingers(area, {
    ...{ camera, xOf, targetOf },
    // A finger on the whole play moves the lanes: no other one may.
    isOn: () => isTimed() && !overview.isDown(),
    rows: () => area.querySelector(".rows"),
    on: {
      down: holdOn,
      ...{ grab, pull, drop, letBe, rest },
      scrub(x, isHeld) {
        const s = timedAt(x);
        if (isHeld) on.seek(s, true);
        else goTo(s);
      },
    },
  });

  /** A tap in an open strip, or the press of a key on one of its buttons. */
  function clicked(e: MouseEvent): void {
    const last = fingers.tapped();
    // A keyboard points nowhere.
    const isPointed = e.clientX !== 0 || e.clientY !== 0;
    if (last === "slid" && isPointed) return;
    if (last !== null && last !== "slid") return meet(last.target, last.x);
    const met = (e.target as Element).closest(".block");
    const { take } = drawn!.placed.find((one) => one.block === met) ?? {};
    if (isPointed || !take) meet(targetOf(e), isPointed ? xOf(e) : null);
    else if (drawn!.model.look === "desk") goTo(take.startS);
    else on.select(take.takeId);
  }
  /** `x` is `null` for a key. */
  function meet(target: Target, x: number | null): void {
    if (target.is === "button") return;
    if (target.is === "pin") {
      const hit = drawn!.dots[target.n];
      if (hit) tapDot(hit.dot, x === null ? null : camera.s(x));
    } else if (target.is === "grip") {
      resumes = false;
      speech.listen(target.spot);
    } else if (target.is === "speech") tapSpeech(target.spot, x ?? 0);
    else if (target.is === "take") tapTake(target.takeId, x ?? 0);
    else {
      pick(null);
      goTo(timedAt(x ?? 0));
    }
  }
  /** The first tap means what is said there, the second one the take. */
  function tapSpeech({ takeId, index }: SpeechId, x: number): void {
    const { look, canEdit } = drawn!.model;
    const isAgain = picked !== null && isSameSpeech(picked, { takeId, index });
    if (!canEdit || (isAgain && look === "open")) return tapTake(takeId, x);
    pick({ takeId, index });
    speech.meant();
    playFrom(timedAt(x, true));
  }
  function tapTake(takeId: string, x: number): void {
    pick(null);
    if (drawn!.model.look === "desk") {
      const take = speech.play().takes.find((one) => one.takeId === takeId);
      return goTo(secondIn(take, x));
    }
    on.select(takeId);
    rest(false);
  }
  /** The second at `x`, but not the end of `take`, from where on it says
   *  nothing. */
  function secondIn(take: EditedTake | undefined, x: number): number {
    const s = timedAt(x);
    const isAtEnd = take && s >= endOf(take) - SAME_MOMENT_S;
    return isAtEnd ? timedAt(x, true) : s;
  }

  function blockOf(
    { take, look, isMissing, hasSound }: StripBlock,
    name: string,
    of: StripModel["look"],
  ): HTMLElement {
    const isOpen = of === "open";
    const span = `${clock(take.startS)} to ${clock(endOf(take))}`;
    // Else each speech has its own sound, and lies where the words would.
    const isSpoken = speech
      .play()
      .lanes.some((lane) =>
        lane.speeches.some((one) => one.takeId === take.takeId),
      );
    const words = isOpen && take.lengthS >= WORDS_FROM_S && !isSpoken;
    // Its taps are heard by the lanes.
    const block = button(
      words ? clock(take.lengthS) : "",
      `${name}, ${span}${isMissing ? ", cannot be played" : ""}`,
      () => undefined,
    );
    const sound = hasSound && hasRoom(of) && !isSpoken ? soundOf(take) : null;
    if (sound !== null) block.prepend(sound);
    const is = [isMissing ? "missing" : "", isSpoken ? "spoken" : ""];
    block.className = ["block", look, ...is].filter(Boolean).join(" ");
    if (!hasRoom(of)) block.tabIndex = -1;
    return block;
  }

  /** Who it is: a button where a tap does something. */
  function nameOf(
    { actorId, name, tap }: StripLane,
    look: StripModel["look"],
  ): HTMLElement {
    if (look === "desk") {
      const plain = document.createElement("span");
      plain.textContent = name;
      return plain;
    }
    const verb = { add: "Add", play: "Play", select: "Select" }[tap];
    const label = button(name, `${verb} ${called(name)}`, () =>
      on.pick(actorId),
    );
    if (look !== "open") label.tabIndex = -1;
    return label;
  }

  function muteOf({ actorId, name, isMuted }: StripLane): HTMLElement {
    const mute = button("", `Mute ${name}`, () => on.mute(actorId));
    mute.className = "mute";
    mute.setAttribute("aria-pressed", String(isMuted));
    mute.insertAdjacentHTML("afterbegin", SPEAKER);
    return mute;
  }

  /** No finger and no mark is left of what was shown before. */
  function forget(): void {
    fingers.reset();
    overview.reset();
    resumes = false;
    pick(null);
    spot = null;
  }

  /** What stands for it once all is made anew. In a lane that is looked for
   *  only there: two actors may be called alike. */
  function whatHasFocus(): (() => HTMLElement | null | undefined) | null {
    const { activeElement } = document;
    if (activeElement === null || !root.contains(activeElement)) return null;
    const label = activeElement.getAttribute("aria-label");
    const laneOf = (one: Element) => one.closest<HTMLElement>(".lane");
    const actorId = laneOf(activeElement)?.dataset["actorId"];
    // These two are there once, and are called otherwise after a rename.
    const part = [".name", ".mute"].find((one) => activeElement.matches(one));
    return () =>
      [...root.querySelectorAll<HTMLElement>(part ?? "[aria-label]")].find(
        (one) =>
          laneOf(one)?.dataset["actorId"] === actorId &&
          (part !== undefined || one.getAttribute("aria-label") === label),
      );
  }

  function render(model: StripModel): void {
    const isOpen = model.look === "open";
    // All in it is made anew: what the person had scrolled to and what had
    // the focus is not to be lost.
    const scrolled = root.querySelector(".rows")?.scrollTop ?? 0;
    const focused = whatHasFocus();
    const isAnother = drawn?.model.look !== model.look;
    const timed = isTimedIn(model);
    if (isAnother || timed !== isTimed()) forget();
    root.className = `strip ${model.look}${timed ? " timed" : ""}`;
    const placed: { block: HTMLElement; take: StripBlock["take"] | null }[] =
      [];
    const dots: { dot: StripDot; shown: HTMLElement }[] = [];
    const runs: DrawnLane[] = [];
    const lanes = model.lanes.map((lane) => {
      const { actorId, name } = lane;
      const run = div("run");
      runs.push({ actorId, name, run });
      for (const block of model.blocks) {
        if (block.take.actorId !== actorId) continue;
        const shown = blockOf(block, name, model.look);
        placed.push({ block: shown, take: block.take });
        run.append(shown);
      }
      if (model.live?.actorId === actorId) {
        const shown = div("block");
        placed.push({ block: shown, take: null });
        run.append(shown);
      }
      const label = nameOf(lane, model.look);
      label.classList.add("name");
      const classes = [
        "lane",
        lane.isNow ? "now" : "",
        lane.isUsed ? "" : "unused",
        lane.isMuted ? "muted" : "",
      ];
      const mute = lane.isUsed && hasRoom(model.look) ? [muteOf(lane)] : [];
      const row = div(
        classes.filter(Boolean).join(" "),
        ...[...mute, label, div("track", run)],
      );
      row.dataset["actorId"] = actorId;
      row.style.setProperty("--colour", laneColour(lane.n));
      return row;
    });
    if (timed) layer.build(runs, speech.play());
    // Over the speeches.
    for (const dot of isOpen ? model.dots : []) {
      const lane = runs.find((one) => one.actorId === dot.actorId);
      if (lane === undefined) continue;
      const shown = dotOf(dot, lane.name);
      dots.push({ dot, shown });
      lane.run.append(shown);
    }
    const headText = document.createElement("b");
    const head = div("head", headText);
    const over = div("over", head);
    const rows = div("rows", ...lanes);
    if (timed) {
      rows.replaceChildren(div("stack", ...lanes, layer.spans));
      layer.spans.append(pauseMarks.bands);
      over.append(pauseMarks.numbers, layer.badge);
      area.replaceChildren(time, along, layer.ruler, rows, over);
    } else area.replaceChildren(rows, over);
    const play = button("▶", "Play the scene", on.playPause);
    play.className = "play";
    const toggle = button(
      isOpen ? "✕" : "▲",
      isOpen ? "Close the takes" : "Open the takes",
      on.toggle,
    );
    toggle.className = "toggle";
    play.disabled = toggle.disabled = model.look === "still";
    play.style.visibility = model.blocks.length > 0 ? "" : "hidden";
    toggle.style.visibility = model.canOpen ? "" : "hidden";
    if (area.parentNode === root) {
      drawn!.play.replaceWith(play);
      drawn!.toggle.replaceWith(toggle);
    } else {
      root.replaceChildren(overview.element, play, area, says, whole, toggle);
    }
    for (const one of [overview.element, says, whole]) one.hidden = !timed;
    const parts = { over, head, headText, play, toggle };
    drawn = { model, placed, lanes: runs, dots, ...parts };
    drawnBy = [];
    // Who was just taken at hand is seen, however many there are.
    const nowId = model.lanes.find((lane) => lane.isNow)?.actorId;
    const isOther = nowId !== shownId;
    shownId = nowId;
    if (isAnother || isOther)
      rows.querySelector(".now")?.scrollIntoView?.(NEAREST);
    else rows.scrollTop = scrolled;
    focused?.()?.focus({ preventScroll: true });
    if (timed && isAnother) isNewlyOpen = true;
    // The page may be seen before the next frame comes.
    if (timed) placeTimed(speech.play());
    else placeShares();
    placeHead();
  }

  /** Whose lane came into sight last. */
  let shownId: string | undefined;

  // ---- in every frame of an open strip ----

  const time = document.createElement("output");
  time.className = "time";
  let lastMs = performance.now();
  /** What was drawn last; nothing is drawn twice. */
  let drawnBy: readonly unknown[] = [];
  let mappedBy: readonly unknown[] = [];
  /** The play head has to come into sight. */
  let isNewlyOpen = false;

  function setText(element: Element, text: string): void {
    if (element.textContent !== text) element.textContent = text;
  }

  /** What was changed or heard last, or what a finger can do here. */
  function say(play: SeenPlay): ReturnType<typeof spotWords> {
    const { lanes, canEdit } = drawn!.model;
    const calls = (id: string): string =>
      lanes.find((lane) => lane.actorId === id)?.name ?? "";
    const place = held?.spot ?? spot;
    const stop = held?.pulled?.stop ?? null;
    const words = place && spotWords(play.lanes, place, calls, stop);
    const isHint =
      canEdit && play.lanes.some((lane) => lane.speeches.length > 0);
    setText(saysNumber, words?.number ?? "");
    setText(saysWords, words?.words ?? (isHint ? HINT : ""));
    saysNumber.classList.toggle("stopped", held?.pulled?.isStopped === true);
    says.disabled = words === null;
    return words;
  }

  /** Puts the takes, their pins and all that lies on them where they are in
   *  the view. */
  function placeTimed(play: SeenPlay): void {
    const { placed, dots, lanes } = drawn!;
    const { start, perS } = camera.view();
    for (const { run } of lanes) run.style.translate = `${-start * perS}px 0`;
    const timesOf = (takeId: string) =>
      play.takes.find((take) => take.takeId === takeId);
    for (const { block, take } of placed) {
      if (take === null) continue;
      const { startS, lengthS } = timesOf(take.takeId) ?? take;
      block.style.left = `${startS * perS}px`;
      block.style.width = `${lengthS * perS}px`;
    }
    for (const { dot, shown } of dots) {
      const was = placed.find((one) => one.take?.takeId === dot.takeId)?.take;
      const now = timesOf(dot.takeId);
      const s =
        was && now ? sceneSecond(now, takeSecond(was, dot.sceneS)) : dot.sceneS;
      shown.style.left = `${s * perS}px`;
    }
    const isThere = (one: SpeechId | null): boolean =>
      one !== null && speechIn(play.lanes, one) !== null;
    if (!isThere(picked)) pick(null);
    if (!isThere(spot)) spot = null;
    const isPull = held !== null && held.spot.end === undefined;
    root.classList.toggle("pulls", isPull);
    drawAlong();
    layer.place(play, { picked, held, spot, words: say(play) });
    const { tidied } = drawn!.model;
    root.classList.toggle("tidies", tidied !== null);
    pauseMarks.place(play.lanes, tidied ?? []);
  }

  function timedFrame(headS: number): void {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, now - lastMs) / 1000);
    lastMs = now;
    fingers.frame(dt);
    const play = speech.play();
    if (!layer.isBuiltOf(play)) render(drawn!.model);
    const { over, dots, model } = drawn!;
    const endS = Math.max(sceneLengthS(play.takes), headS);
    // A play that grows or shrinks under a finger cannot be aimed at.
    const isHeld = isAnyDown();
    const totalS = isHeld ? Math.max(endS, camera.room().totalS) : endS;
    camera.fit(totalS, over.getBoundingClientRect().width);
    if (isNewlyOpen) {
      isNewlyOpen = false;
      camera.follow();
      const x = camera.x(headS);
      if (x < 0 || x > camera.room().wide) {
        camera.stop();
        camera.look({ ...camera.view(), start: headS - 1 });
        camera.follow();
      }
    }
    camera.frame(dt, headS, isPlayingNow, isHeld);
    const view = camera.view();
    const { wide } = camera.room();
    const by = [
      ...[view.start, view.perS, wide, camera.room().totalS, play],
      ...[picked, held, held?.pulled, spot, model],
    ];
    if (by.length !== drawnBy.length || by.some((v, i) => v !== drawnBy[i])) {
      drawnBy = by;
      placeTimed(play);
    }
    const map = [play, model, camera.room().totalS];
    if (map.some((v, i) => v !== mappedBy[i])) {
      mappedBy = map;
      const used = model.lanes.filter((lane) => lane.isUsed);
      overview.draw(
        used.map(({ actorId, n, isMuted }) => {
          return { actorId, isMuted, colour: laneColour(n) };
        }),
        play,
      );
    }
    overview.frame(headS);
    for (const { dot, shown } of dots) shown.classList.toggle("now", isAt(dot));
    placeHead();
    setText(time, `${clock(headS)}.${Math.floor((headS * 10) % 10)}`);
    const wholeSays = camera.isWhole() ? "Back" : "Whole play";
    setText(whole, wholeSays);
    whole.setAttribute("aria-label", wholeSays);
  }
  let isPlayingNow = false;

  const share = (s: number): string => `${(100 * s) / shownS}%`;
  /** Puts the takes where they are in the whole of a strip without a view. */
  function placeShares(): void {
    const { model, placed } = drawn!;
    const startS = model.live?.startS ?? 0;
    const live = { startS, lengthS: Math.max(0, drawnHeadS - startS) };
    for (const { block, take } of placed) {
      const { startS: fromS, lengthS } = take ?? live;
      block.style.left = share(fromS);
      block.style.width = share(lengthS);
    }
  }

  function placeHead(): void {
    const { head, headText } = drawn!;
    if (isTimed()) head.style.translate = `${camera.x(drawnHeadS)}px 0`;
    else head.style.left = share(drawnHeadS);
    setText(headText, clock(drawnHeadS));
  }

  function frame(headS: number, isPlaying: boolean): void {
    if (drawn === null) return;
    drawnHeadS = headS;
    isPlayingNow = isPlaying;
    sign(drawn.play, isPlaying);
    if (isTimed()) return timedFrame(headS);
    const { model } = drawn;
    // A strip that shrinks or grows under a dragging finger cannot be aimed.
    if (down === null || !isDragged) {
      const lastS = sceneLengthS(model.blocks.map((b) => b.take));
      shownS = stripLengthS(Math.max(headS, lastS));
    }
    placeShares();
    placeHead();
  }
  function headX(): number {
    if (drawn === null) return 0;
    const { left, width } = drawn.over.getBoundingClientRect();
    if (!isTimed()) return left + (drawnHeadS / shownS) * width;
    return left + Math.min(width, Math.max(0, camera.x(drawnHeadS)));
  }
  return {
    render,
    frame,
    headX,
    showReplay({ spot: { takeId, index, end }, from, to }) {
      if (!isTimed()) return;
      resumes = false;
      spot = { takeId, index, ...(end && { end }) };
      const isPicked = picked !== null && isSameSpeech(picked, spot);
      pick(end || isPicked ? { takeId, index } : null);
      camera.show(from, to);
    },
  };
}
