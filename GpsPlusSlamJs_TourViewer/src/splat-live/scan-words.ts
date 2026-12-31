/**
 * What the live splat page says and offers about a scan of this phone that
 * waits for its splat: on the start page, and beside a run that is there. Pure.
 *
 * @see scan-words.ts.md
 */

import {
  canLetGo,
  canStartNext,
  canTrain,
  type LiveState,
  unsaved,
} from "./live-slice.js";
import type { Words } from "./live-words.js";
import { automatic, type ScanState, waitsBeside } from "./scan-slice.js";

/** `make`: a splat of the copy. `reopen`: the person's file, without a file
 *  dialog. `choose`: the file dialog. */
export type ScanAction = "make" | "reopen" | "choose" | "remove" | "share";

export interface ScanButton {
  readonly does: ScanAction;
  readonly text: string;
}

/** What the start page shows in place of its own words. */
export interface ScanCard {
  readonly head: string;
  readonly body: readonly string[];
  readonly main: ScanButton | null;
  readonly second: ScanButton | null;
  /** It is on its way: nothing else is offered. */
  readonly busy: boolean;
}

const DAY_MS = 86_400_000;
const dayOf = (ms: number): number => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
};
/** "today", "yesterday" or "12 March". */
export function whenOf(at: number, now: number): string {
  const days = dayOf(now) - dayOf(at);
  if (days === 1) return "yesterday";
  // A clock that went back makes no scan of tomorrow.
  if (days <= 0) return "today";
  return new Intl.DateTimeFormat("en-GB", {
    ...{ day: "numeric", month: "long" },
  }).format(at);
}

const TROUBLE: Readonly<Record<NonNullable<ScanState["trouble"]>, string>> = {
  "in-use": "Another tab is using this scan right now.",
  "not-removed": "The scan could not be removed. Try again.",
  "not-shared": "The recording could not be shared. Try again.",
  "no-file": "Your file could not be opened by itself. Please choose it.",
};
const replacedLine = (scan: ScanState): readonly string[] =>
  scan.replaced === null
    ? []
    : [
        `It took the place of an earlier scan that was never used. That one is still in your file ${scan.replaced}.`,
      ];
/** What becomes of a splat of an earlier visit that is not in the picture. */
const goes = (live: LiveState): boolean =>
  ["left", "not-shown", "damaged"].includes(live.earlier);
const insteadOf = (live: LiveState): string =>
  goes(live) ? " instead of the old one" : "";
const make = (live: LiveState): ScanButton => ({
  does: "make",
  text: `Make the splat${insteadOf(live)}`,
});

const waiting = (head: string): ScanCard => ({
  ...{ head, body: [], main: null, second: null, busy: true },
});
const BUSY: Readonly<Record<NonNullable<ScanState["busy"]>, string>> = {
  opening: "Getting your scan ready",
  removing: "Removing your scan",
  sharing: "Getting your recording ready",
};

/** The start page's words for the scan; null where there is none to speak of. */
export function scanCard(
  live: LiveState,
  scan: ScanState,
  now: number,
): ScanCard | null {
  if (live.phase !== "start" || live.sorting) return null;
  if (scan.busy !== null) return waiting(BUSY[scan.busy]);
  if (scan.asked !== null && scan.look === "looking")
    return waiting(BUSY.opening);
  if (automatic(live, scan) !== "never") return waiting(BUSY.opening);
  if (live.earlier === "looking" || live.earlier === "opening") return null;
  const trouble = scan.trouble === null ? [] : [TROUBLE[scan.trouble]];
  const refused = live.refusal;
  switch (scan.look) {
    case "looking":
    case "none":
      return null;
    case "found":
      return found(live, scan, now, trouble);
    default: {
      if (refused !== null) return null;
      const does = scan.reopens ? "reopen" : "choose";
      return {
        head: scan.look === "gone" ? HEADS.gone : HEADS.damaged,
        body: [
          scan.fileName === null
            ? "Open its zip file to make the splat."
            : `Your file ${scan.fileName} has all of it.`,
          ...trouble,
        ],
        main: {
          does,
          text:
            scan.fileName === null
              ? "Open a zip file"
              : `Open ${scan.fileName} again${insteadOf(live)}`,
        },
        ...{ second: null, busy: false },
      };
    }
  }
}
const HEADS = {
  gone: "Your scan is in your file",
  damaged: "This page cannot read its copy of your scan",
};

function found(
  live: LiveState,
  scan: ScanState,
  now: number,
  trouble: readonly string[],
): ScanCard {
  const second: ScanButton = { does: "remove", text: "Remove this scan" };
  const kept = `Your file ${scan.fileName ?? ""} stays when you remove it here.`;
  if (!canTrain(live))
    return {
      head: "Your scan is safe, but this browser cannot make splats.",
      body: ["Open the recording on a computer.", kept, ...trouble],
      main: { does: "share", text: "Share the recording" },
      ...{ second, busy: false },
    };
  const { refusal } = live;
  const head = `Your scan from ${whenOf(scan.handedAt, now)} is here`;
  if (live.earlier === "held")
    return {
      head: "Another tab is making a splat",
      body: ["Your scan waits here.", ...trouble],
      ...{ main: null, second: null, busy: false },
    };
  return {
    head: refusal?.head ?? head,
    body: [
      ...(refusal === null
        ? scan.tries > 0
          ? ["An earlier try did not make all of it."]
          : []
        : [...refusal.body, `${head}.`]),
      ...replacedLine(scan),
      kept,
      ...trouble,
    ],
    ...{ main: make(live), second, busy: false },
  };
}

/** What to say of the scan while a run is there, over what the card says. */
export function besideScan(
  words: Words,
  live: LiveState,
  scan: ScanState,
): Words {
  if (live.scan !== null && live.scan === scan.id && scan.replaced !== null) {
    if (live.phase !== "preparing" && live.phase !== "training") return words;
    return { ...words, line: [words.line, ...replacedLine(scan)].join(" ") };
  }
  if (!waitsBeside(live, scan) || live.sorting || live.refusal !== null)
    return words;
  if (!["returned", "ended", "failed"].includes(live.phase)) return words;
  const has = scan.look === "found";
  const waits = "Your new scan is waiting.";
  if (live.save === "saved") {
    const line = has ? waits : `${waits} Reload the page to open it.`;
    return { ...words, line: `${words.line} ${line}` };
  }
  const unproven = live.save === "unproven";
  if ((live.save !== "idle" && !unproven) || live.export.status !== "closed")
    return words;
  if (live.phase === "failed" || unproven)
    return { ...words, line: `${words.line} ${waits}` };
  return {
    head: "Save this splat first",
    line: `${waits} ${words.line}`,
  };
}

/** Whether the main button starts the scan, or did so just now: once the splat
 *  is saved. */
export const startsScan = (live: LiveState, scan: ScanState): boolean =>
  scan.look === "found" &&
  (scan.busy === null || scan.busy === "opening") &&
  waitsBeside(live, scan) &&
  canStartNext(live) &&
  canTrain(live);

/** The quiet way to the scan before the splat is saved, which then goes; null
 *  where it is not offered. */
export const insteadText = (live: LiveState, scan: ScanState): string | null =>
  scan.look === "found" &&
  scan.busy === null &&
  waitsBeside(live, scan) &&
  canLetGo(live) &&
  !live.sorting &&
  canTrain(live)
    ? `Use the new scan, and let ${thoseThatGo(live)} go`
    : null;
/** What of the run is in no file, or all of it where nothing is left out. */
function thoseThatGo(live: LiveState): string {
  const [one, two] = unsaved(live);
  if (one === undefined || two !== undefined) return "both splats";
  return one === (live.sharper?.shows ?? "first")
    ? "this splat"
    : `the ${one} splat`;
}

/** On the start page without a scan: one waits in the recorder. */
export const unfinishedLine = (live: LiveState, scan: ScanState): string =>
  scan.unfinished &&
  scan.look === "none" &&
  live.phase === "start" &&
  live.earlier === "none"
    ? "A scan was not finished. Open the recorder to save it."
    : "";
