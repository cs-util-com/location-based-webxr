/**
 * What a scene is called and what is said about it, in the words of the page.
 * No page, no state.
 *
 * Sidecar: `scene-words.ts.md`.
 */

import { called } from "./actor-words";
import type { LastCopy } from "./last-copy";
import type { ImportOutcome } from "./scene-import";
import type { ListedScene } from "./scene-list";

export interface NamedScene extends Pick<
  ListedScene,
  "sceneId" | "name" | "importedFrom" | "madeAtMs" | "importedAtMs"
> {
  /** Nothing was ever recorded in it. */
  readonly isNew?: boolean;
}

const DAY_MS = 86_400_000;

const say = (at: Date, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat("en-GB", options).format(at);
const midnight = (at: Date): number =>
  new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();

/** `Today, 18:10`, `Tuesday, 19:20`, `12 December, 15:30`; with the year when
 *  that is another one. */
export function dayAndTime(atMs: number, nowMs: number): string {
  const [then, now] = [new Date(atMs), new Date(nowMs)];
  const time = say(then, { hour: "2-digit", minute: "2-digit" });
  // Rounded: a day on which the clock is changed has 23 or 25 hours.
  const ago = Math.round((midnight(now) - midnight(then)) / DAY_MS);
  if (ago === 0) return `Today, ${time}`;
  if (ago === 1) return `Yesterday, ${time}`;
  if (ago > 1 && ago < 7) return `${say(then, { weekday: "long" })}, ${time}`;
  const isThisYear = then.getFullYear() === now.getFullYear();
  const year = isThisYear ? {} : { year: "numeric" as const };
  return `${say(then, { day: "numeric", month: "long", ...year })}, ${time}`;
}

/** The same within a sentence. */
const within = (atMs: number, nowMs: number): string =>
  dayAndTime(atMs, nowMs).replace(/^(Today|Yesterday)/, (word) =>
    word.toLowerCase(),
  );

const originOf = ({ importedFrom, sceneId }: NamedScene): string =>
  importedFrom ?? sceneId;

/** Those that were made from the same scene and were on this phone before
 *  `scene`. The names of scenes tell which one came first. */
const before = (
  scenes: readonly NamedScene[],
  scene: NamedScene,
): NamedScene[] =>
  scenes.filter(
    (one) => originOf(one) === originOf(scene) && one.sceneId < scene.sceneId,
  );

/** Which copy of the same scene it is: 1 for the one that was here first. */
export const copyNumberOf = (
  scenes: readonly NamedScene[],
  scene: NamedScene,
): number => before(scenes, scene).length + 1;

const baseTitle = (scene: NamedScene, nowMs: number): string =>
  scene.name ?? (scene.isNew ? "New play" : dayAndTime(scene.madeAtMs, nowMs));

/** Its name, or day and time. A copy that is still called like one before it
 *  gets a number. */
export function titleOf(
  scenes: readonly NamedScene[],
  scene: NamedScene,
  nowMs: number,
): string {
  const title = baseTitle(scene, nowMs);
  const isTwin = before(scenes, scene).some(
    (one) => baseTitle(one, nowMs) === title,
  );
  return isTwin ? `${title} (${copyNumberOf(scenes, scene)})` : title;
}

const copyWords = (n: number): string =>
  ({ 2: "second copy", 3: "third copy" })[n] ?? `copy number ${n}`;

/** Where it came from; empty for one that was made on this phone. */
export function originWords(
  scenes: readonly NamedScene[],
  scene: NamedScene,
  nowMs: number,
  isShort = false,
): string {
  if (scene.importedAtMs === null) return "";
  const n = copyNumberOf(scenes, scene);
  const words =
    n > 1
      ? copyWords(n).replace(/^./, (first) => first.toUpperCase())
      : "From a file";
  return isShort
    ? words
    : `${words}, opened ${within(scene.importedAtMs, nowMs)}`;
}

/** Whether there is a copy, and whether it is one of the scene as it is. */
export function lastCopyWords(
  copy: LastCopy | null,
  isCurrent: boolean,
  nowMs: number,
): string {
  if (copy === null) return "No copy saved yet";
  const words = `Last copy: ${within(copy.atMs, nowMs)}`;
  return isCurrent ? words : `${words}. Changed since`;
}

/** Said of a scene that was just taken out of a file and is open now. `n`:
 *  which copy of the same scene it is; `skipped`: how many parts of the file
 *  were left out. */
export function importedWords({
  n,
  skipped,
  isAlone,
}: {
  readonly n: number;
  readonly skipped: number;
  readonly isAlone: boolean;
}): string {
  const beside = isAlone ? "" : " It is a new one beside your others.";
  const what =
    n > 1
      ? `You had this scene already. This is a ${copyWords(n)}.`
      : `This is the scene from the file.${beside}`;
  if (skipped === 0) return what;
  const left =
    skipped === 1
      ? "1 part of the file could not be used and was left out."
      : `${skipped} parts of the file could not be used and were left out.`;
  return `${what} ${left}`;
}

type Refused = Extract<ImportOutcome, { is: "refused" }>;

const REFUSED: Readonly<
  Record<Exclude<Refused["because"], "missing">, string>
> = {
  "no scene":
    "There is no scene in this file. Choose one that was saved with Save a copy.",
  "nothing in it": "Nothing was recorded in the scene in this file.",
  "too large": "This file is too large for this page. Nothing was opened.",
  "too many actors":
    "More characters play in this file than this page can hold. Nothing was opened.",
  damaged:
    "This file is damaged. Get it once more from where it came from, or save a new copy there.",
  newer:
    "A later version of this page made this file. Load this page again, then open the file once more.",
  older:
    "An older version of this page made this file. It cannot be opened any more.",
  "disk full":
    "There is not enough room on this phone for this scene. Free some space, then open the file again.",
  "not readable":
    "Your phone did not let this page read the file. Save it on this phone first, then open it again.",
};

/** Why a file was not opened, and what helps. */
export function refusalWords(refused: Refused): string {
  if (refused.because !== "missing") return REFUSED[refused.because];
  const { what, actorName } = refused;
  const whose = actorName === "" ? "" : ` of ${called(actorName)}`;
  const are = what === "voice and movement" ? "are" : "is";
  return `The ${what} of a take${whose} ${are} missing from this file. Save a new copy on the phone it came from.`;
}

/** `1 take`, `2 takes`. */
export const count = (n: number, one: string, many: string): string =>
  n === 1 ? `1 ${one}` : `${n} ${many}`;
