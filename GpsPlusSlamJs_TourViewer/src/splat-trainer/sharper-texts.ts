/**
 * What the splat trainer page says about sharper versions: the card above
 * the prints, the bar, the captions and the buttons, from the state alone.
 * No number of a gain is promised anywhere: more steps gave little when it
 * was measured, and often nothing that can be seen. Pure.
 *
 * @see sharper-texts.ts.md
 */

import { canCompare, keptVersion, sharperSeconds } from "./sharper-version.js";
import {
  secondsLeftInSharpening,
  sharpenable,
  sharpeningSeconds,
  type TrainerPageState,
  undecidedVersions,
  undecidedWindows,
  type WindowState,
} from "./trainer-page-slice.js";
import {
  minutesText,
  savedWord,
  STAGE_WORDS,
  stretchesText,
} from "./trainer-words.js";

/** What only the open page keeps going. */
export const KEEP_OPEN =
  "Keep this page open and the screen on. What is not saved is lost when it closes.";

/** The minutes `windows` take together, or "" when nothing measured them. */
const minutesFor = (windows: readonly WindowState[]): string => {
  const s = sharpeningSeconds(windows);
  return s === null ? "" : minutesText(s);
};

/** The card above the prints once the run is done; null for none. */
export interface NextCard {
  readonly head: string | null;
  readonly text: string;
  /** "Make it sharper" is offered, with these words beside it. */
  readonly offer: string | null;
}

/** The card of a done run that has something ready or to offer. */
function readyCard(s: TrainerPageState): NextCard | null {
  const open = sharpenable(s);
  const failed = s.windows.filter((w) => w.sharper?.status === "failed");
  const none =
    failed.length === 0
      ? ""
      : `There is no sharper version of ${stretchesText(failed)}. Your first version is unchanged.`;
  if (open.length === 0)
    return none === "" ? null : { head: null, text: none, offer: null };
  const { stopped } = s.sharpen;
  const head =
    undecidedWindows(s).length > 0
      ? "The finished stretches are ready"
      : "Your splat is ready";
  const some = s.windows.some((w) => w.sharper !== null);
  const text = stopped
    ? "Stopped. Your first version is unchanged."
    : none !== ""
      ? none
      : some
        ? `You can still have ${stretchesText(open)} made sharper. The version you have stays until you have compared.`
        : "If you like it, save it. If it looks soft, the page can try for a sharper version. This one stays until you have compared.";
  const time = minutesFor(open);
  const all = open.length > 1 ? ` for ${countText(open.length)}` : "";
  return { head, text, offer: time === "" ? "" : `${time}${all}` };
}

const countText = (n: number): string =>
  n === 2 ? "both stretches" : `${String(n)} stretches`;

export function nextCard(s: TrainerPageState): NextCard | null {
  if (s.phase !== "done") return null;
  if (s.sharpen.current !== null)
    return { head: null, text: KEEP_OPEN, offer: null };
  const ready = undecidedVersions(s);
  const one = ready.length === 1;
  if (ready.length === 0) return readyCard(s);
  return {
    head: one
      ? `The sharper version of ${stretchesText(ready)} is ready`
      : `${String(ready.length)} sharper versions are ready`,
    text: `${s.sharpen.stopped ? "Stopped. What was finished is kept. " : ""}Compare ${one ? "it" : "each"} with your first version and keep the one you like.`,
    offer: null,
  };
}

/** The button that starts the sharper versions of `picked`, of the `open`
 *  ones that are offered. */
export function startText(
  picked: readonly WindowState[],
  open: readonly WindowState[],
): string {
  if (picked.length === 0) return "Choose a stretch";
  const what =
    open.length === 1
      ? "it"
      : picked.length === 1
        ? stretchesText(picked)
        : picked.length === 2 && open.length === 2
          ? "both"
          : `${String(picked.length)} stretches`;
  const time = minutesFor(picked);
  return `Make ${what} sharper${time === "" ? "" : `, ${time}`}`;
}

/** The bar while a sharper version trains, or while one waits for a choice;
 *  null when neither is so. */
export function sharperBarText(s: TrainerPageState): [string, string] | null {
  const saved = s.save.status === "saved" ? `${savedWord(s)}. ` : "";
  const cur = s.windows.find((w) => w.id === s.sharpen.current);
  if (cur !== undefined) {
    const stage = cur.sharper?.stage ?? "training";
    const left = secondsLeftInSharpening(s);
    const time = left === null ? "" : minutesText(left);
    const now = stage === "training" ? "" : `${STAGE_WORDS[stage]}. `;
    return [
      `Making ${stretchesText([cur])} sharper`,
      `${saved}${now}${time === "" ? "" : `${time.replace("a", "A")} left. `}Your first version stays usable.`,
    ];
  }
  if (undecidedVersions(s).length === 0 || saved !== "") return null;
  return [
    "Which one do you keep?",
    "Nothing is replaced until you choose. Until then the file gets the first version.",
  ];
}

/** What the file holds of the stretches nobody chose about, and that a
 *  version still being made is not in it; empty when neither is so. */
export function versionsInFileText(s: TrainerPageState): string {
  const open = undecidedVersions(s);
  const undecided =
    open.length === 0
      ? ""
      : ` Of ${stretchesText(open)} it holds the first version, because you have not chosen yet.`;
  const making =
    s.sharpen.current === null
      ? ""
      : " A sharper version is still being made and is not in it.";
  return `${undecided}${making}`;
}

/** The caption of a stretch whose sharper version was asked for; null when
 *  none was. */
export function sharperSay(w: WindowState): string | null {
  const v = w.sharper;
  if (v === null) return null;
  switch (v.status) {
    case "training":
      return "Your first version stays while the sharper one is made.";
    case "queued":
      return "Will be made sharper next. This version stays.";
    case "failed":
      return `Your first version is unchanged. There is no sharper one: ${v.why ?? ""}`;
    case "ready":
      return v.choice === null
        ? "Both versions are kept until you choose."
        : `You kept the ${v.choice} version.`;
  }
}

/** The mark on the print of a stretch with a sharper version to choose or
 *  chosen; null when the first version's verdict stands. */
export function sharperMark(w: WindowState): string | null {
  if (!canCompare(w)) return null;
  if (w.sharper?.choice === null) return "Sharper version ready";
  if (keptVersion(w) === "first") return null;
  return w.sharper?.judgement?.verdict === "weak" ? "Sharper, weak" : "Sharper";
}

/** The live line of a print while its sharper version trains. */
export function sharperLive(w: WindowState): string {
  const stage = w.sharper?.stage ?? "training";
  return stage === "training"
    ? `Making it sharper ${String(Math.floor((w.sharper?.progress ?? 0) * 100))} %`
    : STAGE_WORDS[stage];
}

/** The closer look's button for a stretch that is offered one. */
export function offerText(w: WindowState): string {
  const s = sharperSeconds(w);
  return `Make it sharper${s === null ? "" : `, ${minutesText(s)}`}`;
}

/** What the comparison says under its question. */
export function compareText(s: TrainerPageState, w: WindowState): string {
  const choice = w.sharper?.choice ?? null;
  if (choice !== null)
    return `You kept the ${choice} one. You can still change it.`;
  const more = undecidedVersions(s).filter((o) => o.id !== w.id);
  return more.length > 0
    ? `Then comes ${stretchesText(more.slice(0, 1))}.`
    : "You can change your mind later on this page.";
}
