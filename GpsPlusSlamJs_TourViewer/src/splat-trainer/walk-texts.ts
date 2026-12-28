/**
 * What the splat trainer page says about the one splat of a walk, from the
 * state alone: while it is made, when it is done, about the part that is
 * missing or softer, and about the sharper version. The walk is trained in
 * pieces, and no sentence here numbers them: a part of the walk is named by
 * its metres. No gain is promised for a sharper version: more steps gave
 * little when it was measured, and often nothing that can be seen. Pure.
 *
 * @see walk-texts.ts.md
 */

import { escapeHtml as esc } from "gps-plus-slam-app-framework/utils/escape-html";

import { canCompare, isFinished } from "./sharper-version.js";
import type { Verdict } from "./trainer-adapter.js";
import {
  canChoose,
  chosenVersion,
  currentWindow,
  isMissing,
  mustChoose,
  needsDecision,
  secondsLeftInRun,
  secondsLeftInSharpening,
  sharperOffered,
  sharperTakes,
  type TrainerPageState,
  windowsInFile,
  type WindowState,
} from "./trainer-page-slice.js";
import { minutesText, savedWord, STAGE_WORDS } from "./trainer-words.js";
import {
  spansOf,
  walkResult,
  type WalkSpan,
  weakerSpans,
} from "./walk-verdict.js";

const VERDICT_WORD: Readonly<Record<Verdict, string>> = {
  good: "Good",
  weak: "Weak",
  poor: "Not good enough",
};

/** What only the open page keeps going. */
export const KEEP_OPEN =
  "Keep this page open and the screen on, or the run is lost.";

const metres = (m: number): string => String(Math.round(m));

/** How long the walk is, whole metres: to the end of its last piece. */
export const walkMetres = (s: TrainerPageState): string =>
  metres(s.windows.at(-1)?.toM ?? s.recording?.census?.pathM ?? 0);

const lengthOf = (spans: readonly WalkSpan[]): number =>
  spans.reduce(
    (n, { fromM, toM }) => n + Math.round(toM) - Math.round(fromM),
    0,
  );

/** "a", "a and b", "a, b and c". */
function listed(parts: readonly string[]): string {
  const last = parts.at(-1) ?? "";
  return parts.length < 2
    ? last
    : `${parts.slice(0, -1).join(", ")} and ${last}`;
}

const betweenText = (spans: readonly WalkSpan[]): string =>
  listed(
    spans.map(
      ({ fromM, toM }) => `between ${metres(fromM)} and ${metres(toM)} m`,
    ),
  );

const capital = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** The census card's sentences, as markup with escaped numbers. */
export function censusLeadHtml(s: TrainerPageState): string {
  const c = s.recording?.census;
  if (c === null || c === undefined) return "";
  const photos = (n: number, one: string, more: string): string =>
    `<strong>${esc(String(n))} ${n === 1 ? one : more}</strong>`;
  const skipped =
    c.skippedFrames > 0
      ? ` ${photos(c.skippedFrames, "photo is", "photos are")} missing from the file and left out.`
      : "";
  const otherSize =
    c.otherSizeFrames > 0
      ? ` ${photos(c.otherSizeFrames, "photo has", "photos have")} another size than the rest, or none recorded, and ${c.otherSizeFrames === 1 ? "is" : "are"} left out.`
      : "";
  return `<p class="census-lead">Your walk is <strong>${esc(walkMetres(s))} m</strong> long and has <strong>${esc(String(c.frames))} photos</strong>. It becomes <strong>one splat</strong>.${skipped}${otherSize}</p>`;
}

/** The heading over the picture; "" while a splat is made. */
export function headText(s: TrainerPageState): string {
  if (s.phase !== "done" || s.sharpen.current !== null) return "";
  if (mustChoose(s)) return "The sharper version is ready";
  if (needsDecision(s)) return "Your splat did not turn out well";
  return s.save.status === "saved" ? savedWord(s) : "Your splat is ready";
}

/** What trains now is another try with less memory. A sharper version that
 *  began with less, as its first version did, is not. */
function triesAgain(s: TrainerPageState): boolean {
  const w = currentWindow(s);
  if (w !== undefined) return w.lessMemory;
  const first = s.windows.find((x) => x.id === s.sharpen.current);
  return first?.sharper?.lessMemory === true && !first.lessMemory;
}

/** The line on the picture while something trains; "" otherwise. */
export function liveText(s: TrainerPageState): string {
  const w = currentWindow(s);
  const now = w ?? s.windows.find((x) => x.id === s.sharpen.current)?.sharper;
  if (now === undefined || now === null) return "";
  if (triesAgain(s)) return "Trying this place again with less memory";
  const stage = now.stage ?? "training";
  if (stage !== "training") return STAGE_WORDS[stage];
  return w === undefined ? "Making it sharper" : "Computing the picture";
}

/** The mark on the picture; "" without a verdict. */
export function markText(s: TrainerPageState): string {
  if (mustChoose(s)) return "Sharper version ready";
  const verdict = walkResult(s.windows)?.judgement?.verdict;
  if (verdict === undefined) return "";
  if (chosenVersion(s) !== "sharper") return VERDICT_WORD[verdict];
  return verdict === "good" ? "Sharper" : `Sharper, ${VERDICT_WORD[verdict]}`;
}

/** What stands under the line of the walk. */
export function wayText(s: TrainerPageState): string {
  if (s.phase === "training") return "The line fills as your walk is computed.";
  if (s.sharpen.current !== null)
    return "Your first version stays while the sharper one is made.";
  const whole = walkMetres(s);
  return s.windows.some(isMissing)
    ? `${metres(lengthOf(spansOf(windowsInFile(s))))} m of your ${whole} m walk`
    : `Your whole walk, ${whole} m`;
}

/** Where the walk is weaker than its verdict; "" where it is not. */
export function weakerText(s: TrainerPageState): string {
  const spans = weakerSpans(s.windows);
  return spans.length === 0 ? "" : `It is softer ${betweenText(spans)}.`;
}

/** Where the walk has no sharper version and the first one stands in; "" where
 *  there is no such part, or the first one was chosen anyway. */
export function firstInsteadText(s: TrainerPageState): string {
  if (!canChoose(s) || chosenVersion(s) === "first") return "";
  const without = windowsInFile(s).filter((w) => !canCompare(w));
  return without.length === 0
    ? ""
    : `${capital(betweenText(spansOf(without)))} there is no sharper version: the first one stays there.`;
}

/** Why there is no splat of `w`, without its end: "ran out of memory" only
 *  when the trainer said so. */
function whyMissing(w: WindowState): string {
  return w.memoryRanOut
    ? "This device ran out of memory"
    : "The computing stopped unexpectedly";
}

/** Each reason once, with how often it was tried. */
const reasonsText = (missing: readonly WindowState[]): string =>
  [
    ...new Set(
      missing.map(
        (w) => `${whyMissing(w)} there${w.lessMemory ? ", two times" : ""}.`,
      ),
    ),
  ].join(" ");

/** What is said of the part that has no splat, with its button; null where
 *  nothing is missing. */
export function missingTexts(
  s: TrainerPageState,
): { readonly text: string; readonly button: string } | null {
  const missing = s.windows.filter(isMissing);
  if (missing.length === 0) return null;
  const spans = spansOf(missing);
  const length = metres(lengthOf(spans));
  const [one] = spans;
  const end = s.windows.at(-1)?.toM ?? 0;
  const where =
    spans.length === 1 && one !== undefined && one.toM === end
      ? `The last ${length} m are missing.`
      : spans.length === 1 && one?.fromM === 0
        ? `The first ${length} m are missing.`
        : `${length} m are missing, ${betweenText(spans)}.`;
  return {
    text: `${where} ${reasonsText(missing)}`,
    button: `Try the missing ${length} m again`,
  };
}

/** Why a run gave no splat at all, in words. */
export function nothingText(s: TrainerPageState): string {
  const missing = s.windows.filter(isMissing);
  const [first] = missing;
  const twice = missing.every((w) => w.lessMemory) ? ", two times" : "";
  const why = [...new Set(missing.map(whyMissing))]
    .map((r) => `${r}${twice}.`)
    .join(" ");
  // The trainer's own sentence says more than "unexpectedly".
  const said =
    first === undefined || first.memoryRanOut
      ? ""
      : ` ${first.judgement?.say ?? ""}`;
  const help = missing.some((w) => w.memoryRanOut)
    ? " Closing other apps and tabs frees some."
    : "";
  return `${why}${said}${help} The recording is still loaded.`;
}

/** The part of the walk that is kept after a stop. */
export function stoppedText(s: TrainerPageState): string {
  const spans = spansOf(windowsInFile(s));
  const [one] = spans;
  const kept =
    one === undefined
      ? "Nothing was finished yet."
      : spans.length === 1 && one.fromM === 0
        ? `The first ${metres(one.toM)} m are computed and kept.`
        : `${metres(lengthOf(spans))} m of your ${walkMetres(s)} m walk are computed and kept.`;
  const saved =
    s.save.status === "saved" ? ` ${savedWord(s)}: they are in the file.` : "";
  return `${kept} The recording is still loaded.${saved}`;
}

/** The card under the picture that offers a sharper version; null for none. */
export function offerTexts(
  s: TrainerPageState,
): { readonly text: string; readonly time: string } | null {
  if (!sharperOffered(s)) return null;
  const failed = s.windows.find((w) => w.sharper?.status === "failed");
  const text = s.sharpen.stopped
    ? "Stopped. Your first version is unchanged."
    : failed !== undefined
      ? noSharperText(failed)
      : "Does it look soft? The page can compute it again with more steps. This version stays until you have compared.";
  const seconds = sharperTakes(s);
  return { text, time: seconds === null ? "" : minutesText(seconds) };
}

const noSharperText = (w: WindowState): string =>
  `There is no sharper version. Your first version is unchanged. ${w.sharper?.why ?? ""}`.trim();

/** That the sharper version came to nothing, where none is offered again
 *  either; "" otherwise. */
export function noSharperLeftText(s: TrainerPageState): string {
  if (s.phase !== "done" || s.sharpen.current !== null) return "";
  if (sharperOffered(s) || s.windows.some(canCompare)) return "";
  const failed = s.windows.find((w) => w.sharper?.status === "failed");
  return failed === undefined ? "" : noSharperText(failed);
}

/** The bar's two lines; null hides it. `bytes` is the size of the splats that
 *  would be saved. */
export function barTexts(
  s: TrainerPageState,
  bytes: number,
): readonly [string, string] | null {
  if (s.phase === "training") {
    const w = currentWindow(s);
    if (w === undefined)
      return ["Making your splat", "Waiting for your answer"];
    return ["Making your splat", leftText(w.stage, secondsLeftInRun(s))];
  }
  if (s.phase !== "done") return null;
  const sharper = s.windows.find((w) => w.id === s.sharpen.current)?.sharper;
  if (sharper !== undefined && sharper !== null) {
    const left = secondsLeftInSharpening(s);
    return [
      "Making it sharper",
      // A piece's own estimate is no time for the pieces that still wait.
      s.linesUp && sharper.secondsLeft !== null && left === null
        ? `${STAGE_WORDS.training}...`
        : leftText(sharper.stage, left),
    ];
  }
  if (windowsInFile(s).length === 0) return null;
  const practice = s.trainer === "practice";
  if (s.save.status === "saved") {
    return [
      savedWord(s),
      practice
        ? "This practice run saved a placeholder file: it holds no splat yet."
        : "To see it again later, open the file on the viewer page.",
    ];
  }
  return [
    practice ? "One file, without a splat" : `One file, ${sizeText(bytes)}`,
    mustChoose(s)
      ? "Until you choose, the file gets the first version."
      : "Not saved yet. It is lost when the page closes.",
  ];
}

/** The time left over all pieces, or what the trainer does before it can
 *  tell. */
function leftText(stage: WindowState["stage"], seconds: number | null): string {
  const left = seconds === null ? "" : minutesText(seconds);
  if (left !== "") return `${capital(left)} left`;
  return (stage ?? "training") === "training"
    ? "Measuring how fast this device is..."
    : `${STAGE_WORDS[stage ?? "training"]}...`;
}

const sizeText = (bytes: number): string =>
  bytes < 1e6 ? "under 1 MB" : `about ${String(Math.round(bytes / 1e6))} MB`;

/** What somebody who does not see the page hears of a change; "" for nothing. */
export function heardText(s: TrainerPageState): string {
  if (triesAgain(s)) {
    const w = currentWindow(s);
    if (w === undefined)
      return "That part did not work. Trying it again with less memory.";
    return w.memoryRanOut
      ? "That part ran out of memory. Trying it again with less."
      : "That part stopped unexpectedly. Trying it again with less memory.";
  }
  if (s.phase !== "done" || s.sharpen.current !== null) return "";
  return windowsInFile(s).length === 0
    ? "There is no splat."
    : `${headText(s)}.`;
}

/** The stop dialog's sentence, from the live state of the piece it is for. */
export function stopDialogText(s: TrainerPageState): string {
  const w = s.windows.find((x) => x.id === s.stopDialog);
  const spans = spansOf(windowsInFile(s));
  const kept =
    spans.length === 0
      ? "Nothing is finished yet."
      : `${metres(lengthOf(spans))} m are finished and stay on this device.`;
  if (w === undefined) return kept;
  if (w.status === "training")
    return `${kept} The part it works on now is ${String(Math.floor(w.progress * 100))} % done and starts over when you continue.`;
  return isFinished(w)
    ? `${kept} The rest waits until you choose.`
    : `${kept} The part it worked on has just failed. The rest waits until you choose.`;
}

/** What the save dialog says is in the file. */
export function fileText(s: TrainerPageState): string {
  const missing = s.windows.some(isMissing) || s.phase === "stopped";
  const holds = missing
    ? `The file holds ${metres(lengthOf(spansOf(windowsInFile(s))))} m of your ${walkMetres(s)} m walk.`
    : `The file holds your whole walk, ${walkMetres(s)} m.`;
  const verdict = walkResult(s.windows)?.judgement?.verdict;
  const marked =
    verdict === "poor"
      ? "It is marked as not good enough."
      : verdict === "weak"
        ? "It is marked as weak."
        : "";
  const undecided = mustChoose(s)
    ? "It holds the first version, because you have not chosen yet."
    : "";
  const making =
    s.sharpen.current === null
      ? ""
      : "The sharper version is still being made and is not in it.";
  return [
    holds,
    marked,
    weakerText(s),
    undecided || making,
    chosenVersion(s) === "sharper" ? firstInsteadText(s) : "",
  ]
    .filter((t) => t !== "")
    .join(" ");
}

/** What the comparison says under its question. */
export function compareText(s: TrainerPageState): string {
  const choice = chosenVersion(s);
  const mind =
    choice === null
      ? "You can change your mind later on this page."
      : `You kept the ${choice} one. You can still change it.`;
  return `${firstInsteadText(s)} ${mind}`.trim();
}
