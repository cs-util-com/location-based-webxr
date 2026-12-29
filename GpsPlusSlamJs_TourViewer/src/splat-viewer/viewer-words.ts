/**
 * Every sentence the splat viewer says, in one place: what a stretch is
 * like, what comes next on the walk, and what is wrong with a file or a
 * browser. Pure.
 *
 * @see viewer-words.ts.md
 */

import type { SplatPackageRead } from "../splat-view/read-splat-package.js";
import type { PackageStretch } from "../splat-view/splat-package-format.js";

/** How a stretch turned out, or why it cannot be shown: it is not in the file,
 *  or it is and could not be opened here. */
export type Look = "good" | "weak" | "poor" | "missing" | "refused";

type Judged = Pick<PackageStretch, "verdict" | "reasons">;

/** `long` goes on from what it is about: this stretch, or the whole walk. */
const LOOKS: Readonly<Record<Look, { word: string; long: string }>> = {
  good: { word: "Sharp", long: "turned out well." },
  weak: { word: "Blurry", long: "came out blurry." },
  poor: { word: "Foggy", long: "did not turn out: it is mostly fog." },
  missing: { word: "Missing", long: "is not in the file." },
  refused: {
    word: "Not opened",
    long: "could not be opened on this device.",
  },
};

/** The trainer's reasons as somebody would say them; null where the look's
 *  own word says it already. */
const REASONS = new Map<string, string | null>([
  ["ran out of time", "the computer ran out of time"],
  ["no photos to check it on", "too few photos to check it"],
  ["the trainer stopped", "the computer stopped early"],
  ["blurry", null],
  ["a little blurry", null],
]);

const TIPS = new Map([
  ["photos far apart", "Walking slower there gives more photos."],
  [
    "many blurry photos",
    "Holding the phone calmer there gives sharper photos.",
  ],
  ["ran out of time", "Giving it more time may help."],
]);

/** A stretch nobody judged counts as weak: it must not pass for good. */
export function lookOf(
  s: Judged & Pick<PackageStretch, "splat">,
  canShow: boolean,
): Look {
  if (canShow) return s.verdict ?? "weak";
  return s.splat === null ? "missing" : "refused";
}
export const wordOf = (look: Look): string => LOOKS[look].word;
/** A sentence about a stretch, or about the walk when that is all one piece. */
export const longOf = (look: Look, whole: boolean): string =>
  `${whole ? "Your walk" : "This stretch"} ${LOOKS[look].long}`;

/** Why it turned out so, or "". */
export const reasonsOf = (s: Judged): string =>
  s.reasons
    .map((r) => (REASONS.has(r) ? REASONS.get(r) : r))
    .filter((r) => r !== null)
    .join(", ");

/** What would help the next time, or "". */
export const tipOf = (s: Judged): string =>
  s.reasons.map((r) => TIPS.get(r)).find((t) => t !== undefined) ?? "";

/** What is said round the seam into `next`, `metres` before it (behind it
 *  when negative); "" when there is nothing to say. */
export function seamWords(
  from: Look,
  to: { readonly look: Look; readonly stretch: Judged },
  metres: number,
): string {
  if (to.look === "good") {
    return from !== "good" && metres <= 0 ? "Sharp again from here" : "";
  }
  const why = reasonsOf(to.stretch);
  const tail = why === "" ? "" : `: ${why}`;
  const word = wordOf(to.look);
  return metres > 0.5
    ? `${word} in ${String(Math.ceil(metres))} m${tail}`
    : `${word} from here${tail}`;
}

/** What stops the page: a file it cannot show, or a browser that cannot. */
export type TroubleKind =
  | "not-a-walk"
  | "practice"
  | "newer"
  | "damaged"
  | "unreadable"
  | "too-large"
  | "unfinished"
  | "no-memory"
  | "gone"
  | "no-webgl"
  | "lost"
  | "stuck";

/** What a button does. */
export type TroubleAction = "choose" | "reload" | "again";

interface TroubleButton {
  readonly does: TroubleAction;
  readonly label: string;
}

interface TroubleWords {
  readonly title: string;
  readonly text: string;
  /** The main button; null when nothing on this page would help. */
  readonly action: TroubleButton | null;
  /** A second way on, where there is one. */
  readonly other?: TroubleButton;
}

const CHOOSE = { does: "choose", label: "Choose another file" } as const;
const RELOAD = { does: "reload", label: "Reload the page" } as const;
const AGAIN = { does: "again", label: "Show it again" } as const;

export const TROUBLES: Readonly<Record<TroubleKind, TroubleWords>> = {
  "not-a-walk": {
    title: "This is not a saved walk",
    text: 'Choose the zip file you saved when your walk was finished. Its name ends in "-splat.zip".',
    action: CHOOSE,
  },
  practice: {
    title: "This was only a practice run",
    text: "A practice run shows the steps but does not build the place. Run it for real, then open that file.",
    action: CHOOSE,
  },
  newer: {
    title: "This file is newer than this page",
    text: "Reload the page to get its latest version, then open the file again.",
    action: RELOAD,
  },
  damaged: {
    title: "This file is damaged",
    text: "It may not have been copied to the end. Copy or download it again, then open the new copy.",
    action: CHOOSE,
  },
  unreadable: {
    title: "The browser cannot read this file",
    text: "It may have been moved or changed since you chose it. Choose it again.",
    action: { does: "choose", label: "Choose it again" },
  },
  "too-large": {
    title: "This file is too large for this page",
    text: "Nothing is wrong with your walk, but it holds more than the page can open.",
    action: CHOOSE,
  },
  unfinished: {
    title: "Nothing in this file is finished",
    text: "There is nothing to walk through yet. Finish at least a part of the walk, save again, and open that file.",
    action: CHOOSE,
  },
  "no-memory": {
    title: "This device has too little memory",
    text: "Your file is fine. Close other tabs and apps and try again, or open it on a computer.",
    action: RELOAD,
  },
  gone: {
    title: "The page that made this walk does not answer",
    text: "Look whether it is still open and try again. If you saved the walk, you can also open the file here.",
    action: { does: "reload", label: "Try again" },
    other: { does: "choose", label: "Open a saved walk" },
  },
  "no-webgl": {
    title: "This browser cannot show your walk",
    text: "It needs 3D graphics, which are off or missing here. Try a current Chrome, Edge, Firefox or Safari.",
    action: null,
  },
  lost: {
    title: "The picture stopped",
    text: "The device took the graphics memory back. Your file is fine, and you go on where you were.",
    action: AGAIN,
  },
  stuck: {
    title: "The picture does not come",
    text: "Your file is fine, but the browser did not finish drawing it. Reload the page and open it again, or try it in another browser.",
    action: RELOAD,
  },
};

type Refused = Extract<
  SplatPackageRead,
  { kind: "refused" }
>["refusal"]["kind"];
type StretchRefused = Extract<
  Awaited<
    ReturnType<Extract<SplatPackageRead, { kind: "read" }>["readStretch"]>
  >,
  { kind: "refused" }
>["refusal"]["kind"];

/** What the reader's refusal of a whole file is to the person. */
export const TROUBLE_OF_FILE: Readonly<Record<Refused, TroubleKind>> = {
  unreadable: "unreadable",
  "not-a-zip": "not-a-walk",
  "cut-off": "damaged",
  "no-manifest": "not-a-walk",
  "bad-manifest": "damaged",
  "newer-version": "newer",
  practice: "practice",
  "no-splat": "unfinished",
  "too-large": "too-large",
};

/** The same for a stretch, when no other one can be shown either. */
export const TROUBLE_OF_STRETCH: Readonly<Record<StretchRefused, TroubleKind>> =
  {
    "stretch-missing": "damaged",
    "stretch-unreadable": "damaged",
    "too-large": "too-large",
    "no-memory": "no-memory",
    "no-reader": "stuck",
    unreadable: "unreadable",
  };
