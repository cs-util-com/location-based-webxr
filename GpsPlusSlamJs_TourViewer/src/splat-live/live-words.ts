/**
 * What the live splat page says, from its state alone. Pure.
 *
 * @see live-words.ts.md
 */

import {
  lookAt,
  phaseOf,
  type ViewerState,
} from "../splat-viewer/viewer-slice.js";
import type { Look } from "../splat-viewer/viewer-words.js";
import {
  canReplace,
  canSave,
  canTrain,
  didNotPay,
  isOver,
  type LiveState,
  nextPiece,
  sharpensOnceSaved,
  otherOf,
  unsaved,
} from "./live-slice.js";

/** What the card says: a head and one line under it. */
export interface Words {
  readonly head: string;
  readonly line: string;
}

const words = (head: string, line: string): Words => ({ head, line });

const STAGE: Readonly<Record<LiveState["stage"], string>> = {
  "lining-up": "Lining up your photos",
  photos: "Getting your photos ready",
  start: "Making a first splat",
  card: "Preparing the graphics card",
};
const STAY = "You can put the phone down. Keep this page open and in front.";
const LONG =
  "This is a long recording: only its first part becomes a splat here.";
/** `line`, and of a long walk that this is not all of it. */
const orPart = (s: LiveState, line: string, more: string): string =>
  s.pieces > s.goal ? `${line} ${more}` : line;
const PART = "It shows the first part of your walk.";
const inDownloads = (s: LiveState): string =>
  orPart(s, "The file is in your downloads, or on its way.", PART);

/** "splat 2", "splats 1 and 3", "splats 1, 2 and 4". */
function named(numbers: readonly number[]): string {
  const all = [...numbers].sort((a, b) => a - b).map(String);
  const last = all.pop() ?? "";
  return all.length === 0
    ? `splat ${last}`
    : `splats ${all.join(", ")} and ${last}`;
}
const capital = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);
/** Which pieces are missing in the end, or so far. */
function lacks(s: LiveState): string {
  const none = isOver(s)
    ? Array.from({ length: s.goal }, (_, i) => i + 1).filter(
        (n) => !s.finished.includes(n) && n !== (s.kept && s.piece),
      )
    : s.leftOut;
  if (none.length === 0) return "";
  return `${capital(named(none))} could not be made and ${none.length > 1 ? "are" : "is"} left out.`;
}
const joined = (...lines: readonly string[]): string =>
  lines.filter((line) => line !== "").join(" ");

/** While a finished splat is made sharper: that nothing is risked by it. */
const stays = (s: LiveState): string => (s.sharper ? FIRST_STAYS : "");

/** What the card says while a piece of several is made: which one, and that
 *  the picture went on to it. */
function onItsWay(s: LiveState): string {
  const at = `Splat ${String(s.piece)} of ${String(s.goal)}`;
  const turned = s.phase === "preparing" && s.piece > 1 && s.shows === "photo";
  return joined(
    turned ? `${at}, now in the picture.` : `${at}.`,
    lacks(s),
    ...[STAY, s.unkept ? RISK : ""],
  );
}
/** What "Save now" gives, where it is offered. */
const saveNow = (s: LiveState): string =>
  s.finished.length === 0 ? "" : `Save now gives you ${named(s.finished)}.`;

const FIRST_STAYS = "Your first splat stays as it is.";
/** `did` with the one of the two splats that is meant, where there are two. */
const chosen = (did: string, s: LiveState): string =>
  s.sharper === null ? did : `${did} the ${s.sharper.shows} splat`;

const RISK =
  "The newest splat could not be stored in this browser, so a crash would lose it.";
const HERE = "Your splat is still here";

const REPLACES = "Another recording takes its place.";

const EARLIER: Readonly<Record<LiveState["earlier"], string>> = {
  none: "",
  looking: "",
  opening: "Getting back the splat of your earlier visit",
  held: "Another tab is making a splat.",
  "not-shown": `There is a splat of an earlier visit here, but it could not be shown just now. Reload the page to try again. ${REPLACES}`,
  left: `The splat of your earlier visit is still here. Reload the page to see it. ${REPLACES}`,
  newer:
    "A newer version of this page left a splat here. Reload the page to see it.",
  unreadable:
    "There may be a splat of an earlier visit here, but it could not be read just now. Reload the page to try again.",
  damaged: "The splat of an earlier visit is damaged and cannot be shown.",
};
/** On the start page: what became of a splat of an earlier visit. */
export const earlierLine = (s: LiveState): string => EARLIER[s.earlier];

/** What the start page says large, as long as nothing was refused. */
export interface StartWords {
  readonly head: string;
  readonly body: readonly string[];
}
const start = (...body: readonly string[]): StartWords => ({
  ...{ head: "Scan something and get it in 3D", body },
});
const SCAN = start(
  "1 Scan it with the camera.",
  "2 Your phone makes the splat, about 12 minutes.",
);
const SCAN_ONLY = start(
  "This phone can scan, but not make the splat. Open the recording on a computer.",
);
const ELSEWHERE = start(
  "To scan, open gps.csutil.com/splat in Chrome on an Android phone with AR.",
);
export function startWords(s: Pick<LiveState, "scans" | "gpu">): StartWords {
  if (s.scans === "elsewhere") return ELSEWHERE;
  return s.scans === "here" && !canTrain(s) ? SCAN_ONLY : SCAN;
}

/** While a file is opened, before there is a picture. */
export const readingLine = (s: LiveState): string =>
  s.sorting
    ? "Opening your file"
    : s.phase === "reading"
      ? `Reading the recording, ${String(Math.floor(s.read * 100))} %`
      : STAGE[s.stage];

/** A file that was chosen beside a run that came back, and cannot be opened. */
const turnedAway = (s: LiveState): Words | null =>
  s.sorting
    ? words(readingLine(s), "One moment.")
    : s.refusal && words(s.refusal.head, s.refusal.body.join(" "));

/** The card over a saved splat: what of it is not there; null for all of it. */
export function wordsOfSaved(s: ViewerState): Words | null {
  if (phaseOf(s) !== "view") return null;
  if (s.pieces === null)
    return words(
      s.lineDamaged
        ? "The way you walked is damaged in this file"
        : "This file does not say where you walked",
      "So you see the splat from outside. Drag to look\u00a0round.",
    );
  const not = (look: Look): number[] =>
    s.stretches.filter((x) => lookAt(s, x) === look).map((x) => x.number);
  const [refused, missing] = [not("refused"), not("missing")];
  if (refused.length + missing.length === 0) return null;
  return words(
    "A part of this walk is not here",
    joined(
      refused.length === 0
        ? ""
        : `${capital(named(refused))} could not be opened on this device.`,
      missing.length === 0
        ? ""
        : `${capital(named(missing))} ${missing.length > 1 ? "are" : "is"} not in the file.`,
    ),
  );
}

/** The card over the picture. */
export function wordsOf(s: LiveState): Words {
  if (s.walkFailed && canSave(s))
    return words(
      "The walk could not be shown",
      "Your splat is fine. Try the line again, or save it.",
    );
  switch (s.phase) {
    case "start":
    case "reading":
      return words("", "");
    case "asking":
      return asks(s);
    case "returned":
      return (
        turnedAway(s) ??
        // Of the two nothing can be saved before one of them is chosen.
        (s.sharper === null ? afterSave(s) : null) ??
        words(HERE, afterReturn(s))
      );
    case "preparing":
      return words(
        STAGE[s.stage],
        s.goal > 1 ? onItsWay(s) : orPart(s, joined(STAY, stays(s)), LONG),
      );
    case "training":
      if (s.ar.status === "starting") return words("Starting AR", "");
      if (s.ar.status === "error")
        return words(
          "AR could not start",
          "Try again, or copy the log for details.",
        );
      if (s.turning)
        return words("Resting while you look", "It goes on when you let go.");
      if (s.ar.status === "done")
        return words(
          s.ar.early ? "AR test ended early" : "AR test complete",
          "",
        );
      return words(
        "Getting sharper by itself",
        s.goal > 1
          ? onItsWay(s)
          : orPart(s, joined(STAY, s.unkept ? RISK : stays(s)), LONG),
      );
    case "paused":
      return (
        afterSave(s) ??
        words(
          "Paused",
          joined(
            "Nothing is lost. Look\u00a0round as long as you like.",
            saveNow(s),
          ),
        )
      );
    case "finishing":
      return s.turning
        ? words("Finishing", "It rests while you look, and goes on after.")
        : words(
            "Finishing",
            nextPiece({ ...s, finished: [...s.finished, s.piece] }) === null
              ? "A few last steps. Keep this page open."
              : `A few last steps of splat ${String(s.piece)}, then the next. Keep this page open.`,
          );
    case "ended":
      return (
        turnedAway(s) ??
        ofExport(s) ??
        (s.failure === null
          ? null
          : words(
              "Making it sharper did not work",
              joined(
                s.firstUnseen
                  ? `Your first splat is as it was. ${AS_IT_WAS}`
                  : "Here is your first splat again, as it was.",
                ...[canReplace(s) ? REPLACES : "", onceSaved(s)],
              ),
            )) ??
        afterSave(s) ??
        (s.sharper === null ? null : ofTwo(s)) ??
        (s.goal > 1 ? allReady(s) : null) ??
        (s.back === "over"
          ? words(
              HERE,
              orPart(
                s,
                joined(
                  ...["It was never saved. Save it to keep it.", unread(s)],
                  REPLACES,
                ),
                PART,
              ),
            )
          : null) ??
        words(
          "Your splat is ready",
          orPart(s, joined("Save it to keep it.", onceSaved(s)), PART),
        )
      );
    case "failed": {
      const why = s.failure ?? "Training stopped.";
      return (
        ofExport(s) ??
        afterSave(s) ??
        words(
          "It had to stop early",
          s.sharper !== null
            ? joined(
                ...[why, "Both splats are fine and can still be saved."],
                ...[saveKeeps(s), neverSaved(s), saveFirst(s)],
              )
            : s.goal > 1 && s.finished.length > 0
              ? `${why} What is finished is fine${canGoOn(s) ? ": save it, or reload the page to go on from here." : " and can still be saved."}`
              : s.kept === null
                ? `${why} Reload the page to try again.`
                : orPart(
                    s,
                    canGoOn(s)
                      ? `${why} Your splat is fine: save it, or reload the page to go on from here.`
                      : `${why} Your splat is fine and can still be saved.`,
                    PART,
                  ),
        )
      );
    }
  }
}

/** Why "Make it sharper" is not there while nothing keeps the first splat. */
const onceSaved = (s: LiveState): string =>
  sharpensOnceSaved(s)
    ? `It can be made sharper once ${s.sharper === null ? "it" : "your first splat"} is saved.`
    : "";

/** After one of two splats was saved: that the other one was not. */
function otherLeft(s: LiveState): string {
  const [left] = unsaved(s);
  if (s.sharper === null) return unread(s);
  return left === undefined
    ? ""
    : joined(
        howItWent(s),
        saveFirst(s) || `Your ${left} splat is still here and not saved.`,
      );
}

/** Which of two splats would be gone with the page: in no file, and not stored.
 *  The first one is stored before the longer run's. */
function saveFirst(s: LiveState): string {
  if (s.sharper === null || (s.stored && !s.unkept)) return "";
  const gone = unsaved(s).filter((it) => it === "sharper" || !s.stored);
  const [one] = gone;
  if (one === undefined) return "";
  if (gone.length > 1)
    return "Neither splat is stored in this browser. Save both before you close this page.";
  const its = one === s.sharper.shows ? "This" : `Your ${one}`;
  return `${its} splat is not stored in this browser. Save it before you close this page.`;
}

/** That the storage has a sharper splat which it did not give, and what would
 *  take its place. */
const unread = (s: LiveState): string =>
  s.sharper !== null || !s.unseen
    ? ""
    : joined(
        "A sharper splat is here too, but it could not be read just now. Reload the page to try again.",
        s.offer === null ? "" : "Making it sharper again takes its place.",
      );

const AS_IT_WAS =
  "It could not be shown just now, so the picture stays as it was.";
/** What there is to look at in the two: both, or which one could not be put in
 *  the picture. */
function toCompare(s: LiveState): string {
  const isFirst = s.sharper?.shows === "first";
  if (isFirst ? s.firstUnseen : s.unseen) return AS_IT_WAS;
  if (isFirst ? s.unseen : s.firstUnseen)
    return `The ${isFirst ? "sharper" : "first"} one could not be shown just now. It can still be saved.`;
  return "Compare the two.";
}

/** Of a longer run that gave no better splat: that it did not, and why the
 *  first one is shown. */
function howItWent(s: LiveState): string {
  if (!didNotPay(s)) return "";
  return s.sharper?.shows === "first"
    ? "The longer run did not score better, so your first splat is shown."
    : "It did not score better than the first one.";
}

/** Which of the two splats "Save" takes. */
const saveKeeps = (s: LiveState): string =>
  `Save keeps the ${s.sharper?.shows ?? "first"} one.`;
/** That the shown one of two splats is in no file, where that is news. */
function neverSaved(s: LiveState): string {
  if (s.sharper?.other.save !== "saved")
    return canReplace(s) ? "Never saved so far." : "";
  const other = s.sharper.shows === "first" ? "sharper" : "first";
  return `Your ${other} splat is saved, this one is not.`;
}

/** Of the longer plan's own end: that nothing more is offered. Any other reason
 *  for that has nothing to do with the splat. */
const asSharp = (s: LiveState): string =>
  s.sharper?.shows === "sharper" &&
  s.offer === null &&
  !s.enough &&
  !s.unseen &&
  (s.kept?.result ?? null) !== null &&
  !didNotPay(s)
    ? "This is as sharp as it gets."
    : "";

/** The end of a longer run: which splat the picture shows. */
function ofTwo(s: LiveState): Words {
  const isFirst = s.sharper?.shows === "first";
  return words(
    isFirst ? "This is your first splat" : "This is your sharper splat",
    orPart(
      s,
      joined(
        ...[asSharp(s), howItWent(s), toCompare(s)],
        ...[saveKeeps(s), neverSaved(s), saveFirst(s)],
        ...[canReplace(s) ? REPLACES : "", onceSaved(s)],
      ),
      PART,
    ),
  );
}

/** Whether a reload finds what is there now. */
const canGoOn = (s: LiveState): boolean => s.stored && !s.unkept;

/** Before the minutes start: how many pieces, and how long they take. */
function asks({ pieces, ask }: LiveState): Words {
  return words(
    `This walk makes ${String(pieces)}\u00a0splats, about ${String(ask?.minutes ?? 0)} minutes`,
    joined(
      "One after the other, by themselves. Keep this page open and in front.",
      ask?.measured === true ? "" : "The time is a guess for a new phone.",
    ),
  );
}

const SINGLE = "Only a single splat can be made sharper so far.";

/** The end of a run of several pieces. */
function allReady(s: LiveState): Words {
  const [n, all] = [s.finished.length, s.goal];
  const never = s.back === "over" ? `Never saved so far. ${REPLACES}` : "";
  return words(
    n === all
      ? `Your ${String(n)} splats are ready`
      : `${String(n)} of ${String(all)} splats ${n === 1 ? "is" : "are"} ready`,
    joined(lacks(s), "Save puts all of it into one file.", never, SINGLE),
  );
}

/** What a run of several pieces that came back can do. */
function afterReturnOfSeveral(s: LiveState): string {
  const next = `splat ${String(s.between ? nextPiece(s) : s.piece)} of ${String(s.goal)}`;
  const go = !canTrain(s)
    ? "This browser cannot go on with it right now."
    : s.stopped > 1
      ? `It stopped ${often(s)} at ${next}.`
      : s.between
        ? `Go on with ${next}.`
        : `Go on with ${next}, where it stopped.`;
  return joined(go, lacks(s), saveNow(s), REPLACES);
}
const often = (s: LiveState): string =>
  s.stopped === 2 ? "twice" : `${String(s.stopped)} times`;

/** Which of the two splats of a longer run that can go on are in a file. */
function savedAlready(s: LiveState): string {
  const left = unsaved(s);
  if (left.length === 0) return "Both splats are saved already.";
  const [only] = left.length === 1 ? left : [];
  return only === undefined
    ? ""
    : `Your ${otherOf(only)} splat is saved already.`;
}

/** What a run that came back can do, and that going on may not help. */
function afterReturn(s: LiveState): string {
  if (s.goal > 1) return afterReturnOfSeveral(s);
  if (s.sharper !== null) {
    const how = !canTrain(s)
      ? "This browser cannot make it sharper right now, but your first splat is here too."
      : s.stopped < 2
        ? "Go on making it sharper, or take your first splat."
        : `It stopped ${often(s)} at this point. Take your first splat, or try once more.`;
    return joined(how, savedAlready(s), REPLACES);
  }
  if (!canTrain(s))
    return `This browser cannot go on with it right now, but you can keep it like this. ${REPLACES}`;
  if (s.stopped < 2)
    return `Go on where it stopped, or keep it like this. ${REPLACES}`;
  return `It stopped ${often(s)} at this point. Keep it like this, or try once more. ${REPLACES}`;
}

/** What the export asks for or came to, once it was opened. */
function ofExport(s: LiveState): Words | null {
  switch (s.export.status) {
    case "closed":
      return null;
    case "preparing":
      return words("Getting the files ready", "One moment.");
    case "choosing":
      return words(
        s.sharper === null ? "Export splat" : chosen("Export", s),
        joined(
          s.export.sizes.zipped === true
            ? "One file for each splat, together in a zip: they could not be put into one."
            : s.export.sizes.spz === null
              ? ""
              : "One file, to open in a splat editor.",
          s.export.sizes.spz === null
            ? "The small file could not be made, so there is only the full one."
            : "",
          "Tap the picture to go back.",
        ),
      );
    case "writing":
      return words("Exporting", "One moment.");
    case "done":
      return words(
        chosen("Exported", s),
        s.save === "saved"
          ? inDownloads(s)
          : `${inDownloads(s)} Save keeps ${s.pieces > 1 ? "the walk's line and photo positions too" : "the whole walk"} for the viewer.`,
      );
    case "failed":
      return words("Exporting did not work", "Try again.");
  }
}

/** What became of a save, once there was one. */
function afterSave(s: LiveState): Words | null {
  switch (s.save) {
    case "idle":
      return null;
    case "saving":
      return words("Saving", "One moment.");
    case "saved":
      return words(
        chosen("Saved", s),
        isOver(s)
          ? joined(
              ...[inDownloads(s), otherLeft(s), canReplace(s) ? REPLACES : ""],
              s.goal > 1 && nextPiece(s) !== null && canTrain(s) && canGoOn(s)
                ? "Reload the page to go on with the rest."
                : "",
            )
          : `${capital(named(s.finished))} ${s.finished.length > 1 ? "are" : "is"} in your downloads, or on the way. The others can still be made.`,
      );
    case "unproven":
      return words(
        "The chosen file could not be written",
        joined(
          orPart(
            s,
            "A download was started instead. Check that it arrived, or save again.",
            PART,
          ),
          canReplace(s) ? REPLACES : "",
        ),
      );
    case "failed":
      return words("Saving did not work", "Try again.");
  }
}
