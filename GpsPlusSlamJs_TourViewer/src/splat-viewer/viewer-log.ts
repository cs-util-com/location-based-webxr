/**
 * Writes the splat viewer's log: what was opened on which device, how long
 * each stretch took, how fast the picture was drawn, and what went wrong.
 * It is how a problem on a phone nobody can look into comes back, and holds
 * no name of a file or a place.
 *
 * @see viewer-log.ts.md
 */

import { formatFileSize } from "gps-plus-slam-app-framework/utils/format-file-size";

import type { LogLine, RunLog } from "../splat-trainer/run-log.js";
import type { PackageManifest } from "../splat-view/splat-package-format.js";
import type { LoadNote } from "./stretch-loader.js";
import type { TroubleKind } from "./viewer-words.js";

export const VIEWER_LOG_KEY = "splat-viewer.run-log";

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** How long one figure of the row covers, ms. */
const ROW_MS = 30_000;
/** Less drawing than this in half a minute gives no figure, ms. */
const LEAST_MS = 1000;

/**
 * Frames a second for each half minute. The page draws only while something
 * moves, so each figure counts the frames that followed another at once, over
 * the time they took.
 */
export function frameRow() {
  const figures: string[] = [];
  let startedAt: number | null = null;
  let lastAt = 0;
  let going = false;
  let frames = 0;
  let drawnMs = 0;
  let longest = 0;
  return {
    /** A frame at `at` ms. `goesOn`: the next one follows at once. Returns
     *  whether a figure was added. */
    frame(at: number, goesOn: boolean): boolean {
      startedAt ??= at;
      if (going) {
        frames++;
        drawnMs += at - lastAt;
        longest = Math.max(longest, at - lastAt);
      }
      going = goesOn;
      lastAt = at;
      if (at - startedAt < ROW_MS) return false;
      const rate = Math.round((frames * 1000) / Math.max(1, drawnMs));
      figures.push(
        drawnMs < LEAST_MS
          ? "-"
          : `${String(rate)} (longest ${String(Math.round(longest))} ms)`,
      );
      startedAt = at;
      frames = drawnMs = longest = 0;
      return true;
    },
    /** The page was hidden: what comes next is no slow frame. */
    pause(): void {
      going = false;
    },
    text: (): string => figures.join(", "),
  };
}

const TROUBLE_WORDS: Readonly<Partial<Record<TroubleKind, string>>> = {
  lost: "the graphics context was lost",
  stuck: "the picture did not come",
};

export interface ViewerLog {
  /** A file is chosen; a new log begins. Null for one handed over. */
  opening(bytes: number | null): void;
  /** The same for a walk through what a page has made itself: its log goes
   *  on. */
  walking(): void;
  opened(manifest: PackageManifest, lineDamaged: boolean, keep: number): void;
  /** The graphics card and the picture's size, in real pixels. */
  drawing(graphics: string, width: number, height: number): void;
  stretch(note: LoadNote): void;
  frame(at: number, goesOn: boolean): void;
  hidden(hidden: boolean): void;
  trouble(kind: TroubleKind): void;
  line(text: string): void;
}

export function createViewerLog(log: RunLog): ViewerLog {
  let row = frameRow();
  let rowLine: LogLine | null = null;
  return {
    opening(bytes) {
      row = frameRow();
      rowLine = null;
      log.begin();
      log.line(
        bytes === null
          ? "opening a walk handed over by the trainer page"
          : `opening a file of ${formatFileSize(bytes)}`,
      );
    },
    walking() {
      row = frameRow();
      rowLine = null;
      log.line("walking through what is finished");
    },
    opened({ version, stretches, line, walk }, lineDamaged, keep) {
      const inFile = stretches.filter((s) => s.splat !== null).length;
      const way = lineDamaged
        ? "line damaged"
        : line === null
          ? "no line"
          : `line of ${String(line.flat().length)} points in ${String(line.length)} pieces`;
      log.line(
        `version ${String(version)}, ${String(inFile)} of ${String(stretches.length)} stretches in it, ${walk === null ? "length unknown" : `${String(Math.round(walk.lengthM))} m`}, ${way}; holds ${String(keep)} at once`,
      );
    },
    drawing(graphics, width, height) {
      log.line(
        `graphics card: ${graphics}; picture ${String(width)} x ${String(height)} px`,
      );
    },
    stretch(note) {
      const name = `stretch ${String(note.number)}`;
      switch (note.kind) {
        case "started":
          return;
        case "loaded":
          log.line(
            `${name}: ${formatFileSize(note.bytes)}, ${String(note.splats)} splats, read in ${seconds(note.readMs)}, ready after ${seconds(note.drawMs)} more`,
          );
          return;
        case "refused":
          log.line(`${name} cannot be shown: ${note.why}`);
          return;
        case "let-go":
          log.line(`${name} let go`);
          return;
        case "late":
          log.line(`${name} did not load in time`);
      }
    },
    frame(at, goesOn) {
      if (!row.frame(at, goesOn)) return;
      const text = `frames a second each half minute: ${row.text()}`;
      if (rowLine === null) rowLine = log.line(text, true);
      else rowLine.set(text);
    },
    hidden(hidden) {
      row.pause();
      log.line(hidden ? "page hidden" : "page visible again");
    },
    trouble(kind) {
      log.line(`stopped: ${TROUBLE_WORDS[kind] ?? kind}`);
    },
    line: (text) => void log.line(text),
  };
}
