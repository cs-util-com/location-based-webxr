/**
 * What the splat view's check page measures, without the page: its address,
 * the frames per second, where the camera stands and the text a person
 * copies. Pure.
 *
 * @see view-measure.ts.md
 */

import {
  stretchAt,
  type PackageStretch,
  type WalkedLine,
} from "../../splat-view/splat-package-format.js";

export interface ViewOptions {
  /** Load only this many stretches, the first ones; null for all. */
  readonly stretches: number | null;
  /** Turn the camera on the walked line, and count the frames. */
  readonly turn: boolean;
}

/** `?stretches=N&turn=1`; anything else counts as not given. */
export function viewOptions(search: string): ViewOptions {
  const asked = new URLSearchParams(search);
  const count = Number(asked.get("stretches"));
  return {
    stretches: Number.isInteger(count) && count > 0 ? count : null,
    turn: asked.get("turn") === "1",
  };
}

/** Frames per second over the last five seconds, and the lowest such figure
 *  so far; null until five seconds were counted. */
interface RateFigures {
  readonly last: number | null;
  readonly lowest: number | null;
}

interface FrameRate {
  /** A frame was drawn at `now` (ms, never running backwards). */
  frame(now: number): void;
  figures(): RateFigures;
  /** Forget everything: the next frame is the first. */
  restart(): void;
}

const WINDOW_MS = 5000;

export function frameRate(): FrameRate {
  let since: number | null = null;
  let frames: number[] = [];
  let last: number | null = null;
  let lowest: number | null = null;
  return {
    frame: (now) => {
      since ??= now;
      frames = [...frames.filter((t) => t > now - WINDOW_MS), now];
      if (now - since < WINDOW_MS) return;
      last = frames.length / (WINDOW_MS / 1000);
      lowest = Math.min(lowest ?? Infinity, last);
    },
    figures: () => ({ last, lowest }),
    restart: () => {
      since = null;
      frames = [];
      last = null;
      lowest = null;
    },
  };
}

type LinePoint = WalkedLine[number][number];

/** The line's point nearest to the middle of the loaded stretches, which are
 *  given along the walk: one inside a loaded stretch if there is any. Null
 *  when there is none to stand on. */
export function placeOnLine(
  line: WalkedLine | null,
  loaded: readonly Pick<PackageStretch, "fromM" | "toM">[],
): LinePoint | null {
  const first = loaded[0];
  const last = loaded.at(-1);
  if (first === undefined || last === undefined) return null;
  const middle = (first.fromM + last.toM) / 2;
  const off = (p: LinePoint): number => Math.abs(p.atM - middle);
  const points = (line ?? []).flat();
  const inside = points.filter((p) => stretchAt(p.atM, loaded) !== undefined);
  return (inside.length > 0 ? inside : points).reduce<LinePoint | null>(
    (best, p) => (best === null || off(p) < off(best) ? p : best),
    null,
  );
}

/** One stretch's times, null for what has not happened. */
export interface StretchTimes {
  readonly number: number;
  readonly splats: number | null;
  /** Taken out of the file and checked. */
  readonly readMs: number | null;
  /** From the start of its read to the first frame that held it. */
  readonly pictureMs: number | null;
}

/** What the file holds of the walked line; "damaged" is a fault in it. */
export type LineState = "with" | "without" | "damaged";

const LINE_TEXT: Readonly<Record<LineState, string>> = {
  with: "with a line",
  without: "without a line",
  damaged: "line damaged",
};

interface ViewNumbers {
  readonly device: Readonly<Record<string, string>>;
  readonly fileMb: number;
  readonly version: number;
  readonly line: LineState;
  /** Where the camera stands, in words. */
  readonly stand: string;
  readonly picture: { readonly width: number; readonly height: number };
  /** Stretches in the file, loaded or not. */
  readonly inFile: number;
  readonly splatsShown: number;
  readonly stretches: readonly StretchTimes[];
  /** Null when the page does not count frames. */
  readonly rate: RateFigures | null;
  /** The frames were counted while stretches were still loading. */
  readonly loading: boolean;
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

function rateText({ rate, loading }: ViewNumbers): string {
  if (rate === null) return "not counted without ?turn=1";
  if (rate.last === null || rate.lowest === null) return "not yet";
  const during = loading ? ", still loading" : "";
  return `${rate.last.toFixed(1)} (last 5 s), ${rate.lowest.toFixed(1)} (lowest 5 s)${during}`;
}

function stretchText(s: StretchTimes): string {
  const parts = [
    ...(s.splats === null ? [] : [`${String(s.splats)} splats`]),
    s.readMs === null ? "not read" : `read in ${seconds(s.readMs)}`,
    s.pictureMs === null
      ? "not in the picture"
      : `in the picture after ${seconds(s.pictureMs)}`,
  ];
  return `stretch ${String(s.number)}: ${parts.join(", ")}`;
}

/** The page's numbers as lines of text. No file name is in it. */
export function numbersText(n: ViewNumbers): string {
  const loaded = n.stretches.filter((s) => s.splats !== null).length;
  return [
    "Splat view check",
    ...Object.entries(n.device).map(([name, value]) => `${name}: ${value}`),
    `file: ${n.fileMb.toFixed(1)} MB, version ${String(n.version)}, ${
      LINE_TEXT[n.line]
    }`,
    `camera: ${n.stand}`,
    `picture: ${String(n.picture.width)} x ${String(n.picture.height)} px`,
    `splats shown: ${String(n.splatsShown)}, stretches loaded: ${String(
      loaded,
    )} of ${String(n.inFile)}`,
    `frames per second: ${rateText(n)}`,
    ...n.stretches.map(stretchText),
  ].join("\n");
}
