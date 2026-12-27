/**
 * What lies over the lanes of the open strip: speeches with their sound,
 * grips and handles, the gap that is changed, the time marks and the number
 * above them. It draws what it is given and decides nothing.
 *
 * Sidecar: `strip-speeches.ts.md`.
 */

import { HIGH, soundShape } from "./sound-shape";
import type { Pulled, SeenPlay } from "./speech-editor";
import { pauseOf, type LaneSpeech, type SpeechId } from "./speech-lanes";
import {
  isSameSpeech,
  speechIn,
  type SpeechSpot,
  type SpotWords,
} from "./speech-spots";
import type { StripCamera } from "./strip-camera";
import { BESIDE_PX, hasGrip } from "./strip-targets";
import { ticks } from "./strip-view";
import { clock } from "./timeline";

/** How loud a take is at each second of it, 0 to 1. */
type Loudness = (t: number) => number;
type Shape = ReturnType<typeof soundShape>;

/** A lane that is on the page. */
export interface DrawnLane {
  readonly actorId: string;
  readonly name: string;
  /** Goes along with the view. */
  readonly run: HTMLElement;
}

/** A place that a finger holds. */
export interface HeldSpot {
  readonly spot: SpeechSpot;
  /** What would move along. */
  readonly moves: readonly SpeechId[];
  readonly pulled: Pulled | null;
}

/** What is marked in the play. */
export interface Marks {
  /** The speech with handles. */
  readonly picked: SpeechId | null;
  readonly held: HeldSpot | null;
  /** The place that was changed last. */
  readonly spot: SpeechSpot | null;
  readonly words: SpotWords | null;
}

export interface SpeechLayer {
  /** The time marks. */
  readonly ruler: HTMLElement;
  /** Over all lanes: the gap. */
  readonly spans: HTMLElement;
  /** The number of a pull. */
  readonly badge: HTMLElement;
  /** Makes the speeches of these lanes. */
  build(lanes: readonly DrawnLane[], play: SeenPlay): void;
  /** Whether `play` has the speeches that were made. */
  isBuiltOf(play: SeenPlay): boolean;
  /** Puts all of it where it belongs. */
  place(play: SeenPlay, marks: Marks): void;
}

/** `path` stretched over what it is put into. */
export function drawing(path: string, width: number): SVGSVGElement {
  const of = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(of, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${HIGH}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(of, "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}

function make(tag: "div" | "i" | "output", className: string): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

interface DrawnSpeech {
  readonly id: SpeechId;
  readonly name: string;
  readonly speech: HTMLElement;
  /** All of it that was found, slid so that a crop uncovers it. */
  readonly recorded: HTMLElement;
  readonly grip: HTMLElement;
  /** What was cropped, pale. */
  readonly ghost: HTMLElement;
}

const keyOf = ({ takeId, index }: SpeechId): string => `${takeId} ${index}`;
const keysOf = ({ lanes }: SeenPlay): string =>
  lanes.flatMap((lane) => lane.speeches.map(keyOf)).join();
const isIn = (speech: SpeechId, all: readonly SpeechId[]): boolean =>
  all.some((one) => isSameSpeech(one, speech));

/** A press of a key moves a speech by so much, seconds. */
const KEYS: Readonly<Record<string, number>> = {
  ArrowLeft: -0.1,
  ArrowRight: 0.1,
  PageDown: -1,
  PageUp: 1,
};

export function createSpeechLayer(
  camera: StripCamera,
  loudnessOf: (takeId: string) => Loudness | null,
  nudge: (speech: SpeechId, byS: number) => void,
): SpeechLayer {
  const ruler = make("div", "ruler");
  ruler.setAttribute("aria-hidden", "true");
  const band = make("i", "band");
  const spans = make("div", "spans");
  spans.append(band);
  const badge = make("output", "pull");
  let built = "";
  let drawn: readonly DrawnSpeech[] = [];
  /** The shape of each speech, worked out once. */
  const shapes = new WeakMap<Loudness, Map<string, Shape>>();

  function soundOf({ takeId, from, len, cutA, cutB }: LaneSpeech) {
    const loudnessAt = loudnessOf(takeId);
    if (loudnessAt === null) return null;
    const [fromS, lengthS] = [from - cutA, cutA + len + cutB];
    const known = shapes.get(loudnessAt) ?? new Map<string, Shape>();
    shapes.set(loudnessAt, known);
    // A crop changes both, and not what they stand for.
    const key = `${fromS.toFixed(3)} ${lengthS.toFixed(3)}`;
    const shape =
      known.get(key) ?? soundShape((t) => loudnessAt(fromS + t), lengthS);
    known.set(key, shape);
    return drawing(shape.path, shape.width);
  }

  function speechOf(one: LaneSpeech, n: number, name: string): DrawnSpeech {
    const { takeId, index } = one;
    const id = { takeId, index };
    const speech = make("div", "speech");
    const wave = make("div", "wave");
    const recorded = make("div", "recorded");
    const sound = soundOf(one);
    if (sound !== null) recorded.append(sound);
    wave.append(recorded);
    speech.append(wave);
    speech.tabIndex = 0;
    speech.setAttribute("role", "slider");
    speech.setAttribute("aria-label", `${name}, speech ${n + 1}`);
    speech.addEventListener("keydown", (e) => {
      const byS = KEYS[e.key];
      if (byS === undefined) return;
      e.preventDefault();
      nudge(id, byS);
    });
    const [grip, ghost] = [make("i", "grip"), make("i", "ghost")];
    if (sound !== null) ghost.append(sound.cloneNode(true));
    return { id, name, speech, recorded, grip, ghost };
  }

  /** What the speeches were placed by last: sliding the lanes moves none. */
  let placedBy: readonly unknown[] = [];

  function placeSpeeches(play: SeenPlay, marks: Marks): void {
    const { picked, held, spot } = marks;
    const view = camera.view();
    const { perS } = view;
    const by = [built, play, perS, picked, held, held?.pulled, spot];
    if (by.every((v, i) => v === placedBy[i])) return;
    placedBy = by;
    const px = (s: number): string => `${s * perS}px`;
    const stop = held?.pulled?.stop ?? null;
    const stopping =
      stop === null || stop.passes
        ? undefined
        : play.lanes
            .find((lane) => lane.actorId === stop.by)
            ?.speeches.find((one) => isIn(one, held!.moves));
    for (const { speeches } of play.lanes) {
      speeches.forEach((one, n) => {
        const parts = drawn.find(({ id }) => isSameSpeech(id, one));
        if (parts === undefined) return;
        const { speech, recorded, grip, ghost } = parts;
        const { at, len, cutA, cutB } = one;
        const isPicked = picked !== null && isSameSpeech(picked, one);
        speech.style.left = px(at);
        speech.style.width = `${Math.max(2, len * perS)}px`;
        recorded.style.left = px(-cutA);
        recorded.style.width = px(cutA + len + cutB);
        speech.classList.toggle("picked", isPicked);
        speech.classList.toggle("moves", isIn(one, held?.moves ?? []));
        speech.classList.toggle("stops", stopping === one);
        speech.setAttribute("aria-valuenow", at.toFixed(1));
        speech.setAttribute("aria-valuetext", `at ${clock(at)}`);
        ghost.hidden = !isPicked || cutA + cutB === 0;
        ghost.style.left = px(at - cutA);
        ghost.style.width = px(cutA + len + cutB);
        grip.hidden = isPicked || !hasGrip(speeches, n, view);
        grip.style.left = `${at * perS - BESIDE_PX}px`;
        const isSpot = spot !== null && !spot.end && isSameSpeech(spot, one);
        grip.classList.toggle("now", isSpot);
      });
    }
  }

  function placeGap(play: SeenPlay, { held, spot, words }: Marks): void {
    const { perS, start } = camera.view();
    const { wide } = camera.room();
    const place = held?.spot ?? spot;
    const isGap = place !== null && place.end === undefined;
    const rest = isGap ? pauseOf(play.lanes, place) : null;
    band.hidden = rest === null;
    if (rest !== null) {
      const from = Math.min(rest.from, rest.to);
      band.style.translate = `${(from - start) * perS}px 0`;
      band.style.width = `${Math.abs(rest.pauseS) * perS}px`;
      band.classList.toggle("overlaps", rest.pauseS < 0);
      band.classList.toggle("held", held !== null);
    }
    badge.hidden = held === null || words === null;
    if (badge.hidden) return;
    badge.textContent = words!.isAtOnce
      ? `${words!.number} at once`
      : words!.number;
    badge.classList.toggle("natural", held!.pulled?.isNatural === true);
    badge.classList.toggle("stopped", held!.pulled?.isStopped === true);
    const speech = speechIn(play.lanes, held!.spot);
    const middleS =
      rest === null
        ? (speech?.at ?? 0) + (speech?.len ?? 0) / 2
        : (rest.from + rest.to) / 2;
    const half = badge.offsetWidth / 2 + 2;
    const x = (middleS - start) * perS;
    const inside = Math.min(wide - half, Math.max(half, x));
    badge.style.translate = `calc(${inside.toFixed(1)}px - 50%) 0`;
  }

  function drawRuler(): void {
    const { start, perS } = camera.view();
    const { wide, totalS } = camera.room();
    const { stepS, minorS } = ticks(perS);
    ruler.style.setProperty("--big", `${stepS * perS}px`);
    ruler.style.setProperty("--small", `${minorS * perS}px`);
    ruler.style.setProperty("--from", `${-start * perS}px`);
    ruler.style.setProperty("--end", `${(totalS - start) * perS}px`);
    const first = Math.max(0, Math.ceil(start / stepS - 1e-6));
    const last = Math.floor(
      Math.min(totalS, start + wide / perS) / stepS + 1e-6,
    );
    const numbers = Array.from(
      { length: Math.max(0, last - first + 1) },
      (_, i) => (first + i) * stepS,
    );
    while (ruler.children.length > numbers.length) ruler.lastChild!.remove();
    numbers.forEach((s, i) => {
      const number = ruler.children[i] ?? ruler.appendChild(make("i", ""));
      const tenth = stepS < 1 ? `.${Math.round(s * 10) % 10}` : "";
      number.textContent = `${clock(s + 1e-6)}${tenth}`;
      // The first one would be cut off at the edge.
      const x = Math.max(12, (s - start) * perS);
      (number as HTMLElement).style.translate = `calc(${x}px - 50%) 0`;
    });
  }

  return {
    ruler,
    spans,
    badge,
    build(lanes, play) {
      built = keysOf(play);
      placedBy = [];
      drawn = lanes.flatMap(({ actorId, name, run }) => {
        const lane = play.lanes.find((one) => one.actorId === actorId);
        const parts = (lane?.speeches ?? []).map((one, n) =>
          speechOf(one, n, name),
        );
        run.append(...parts.flatMap((p) => [p.ghost, p.speech, p.grip]));
        return parts;
      });
    },
    isBuiltOf: (play) => keysOf(play) === built,
    place(play, marks) {
      placeSpeeches(play, marks);
      placeGap(play, marks);
      drawRuler();
    },
  };
}
