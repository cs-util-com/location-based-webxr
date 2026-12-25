// What a scene is called and what is said about it. No page, no state.
import { CHARACTERS, NOW } from "./data.js";

const DAY_MS = 86400000;
const list = new Intl.ListFormat("en");
const day = (at, options) => new Intl.DateTimeFormat("en-GB", options).format(at);
const midnight = (at) => new Date(at.getFullYear(), at.getMonth(), at.getDate());

/** "Today, 18:10", "Tuesday, 19:20", "12 December, 15:30". */
export function dayAndTime(at, now = NOW) {
  const [then, today] = [new Date(at), new Date(now)];
  const time = day(then, { hour: "2-digit", minute: "2-digit" });
  // Rounded, since a day with a change of the clock has 23 or 25 hours.
  const ago = Math.round((midnight(today) - midnight(then)) / DAY_MS);
  if (ago === 0) return `Today, ${time}`;
  if (ago === 1) return `Yesterday, ${time}`;
  if (ago > 1 && ago < 7) return `${day(then, { weekday: "long" })}, ${time}`;
  const year = then.getFullYear() === today.getFullYear() ? {} : { year: "numeric" };
  return `${day(then, { day: "numeric", month: "long", ...year })}, ${time}`;
}

const within = (at) => dayAndTime(at).replace(/^(Today|Yesterday)/, (word) => word.toLowerCase());

export const lengthOf = ({ takes }) => Math.max(0, ...takes.map((take) => take.startS + take.lengthS));

/** "0:48", "2:16". */
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;

/** Who plays, each once, in the order of their first take in the list. */
export const castOf = ({ takes }) => [...new Set(takes.map((take) => take.who))];
export const castInWords = (scene) => list.format(castOf(scene).map((who) => CHARACTERS[who].name));

export const waitingOf = ({ takes }) => takes.filter((take) => take.isOpen).length;

const baseTitle = (scene) => scene.name || (scene.takes.length === 0 ? "New scene" : dayAndTime(scene.at));
const originOf = (scene) => scene.from ?? scene.id;
/** Those made from the same scene, the one that was here first in front. */
const familyOf = (scenes, scene) => scenes.filter((one) => originOf(one) === originOf(scene));

/** Which copy of the same scene it is: 1 for the one that was here first. */
export const copyOf = (scenes, scene) => familyOf(scenes, scene).indexOf(scene) + 1;

/** Its name, or day and time. A copy that is still called like one before it
 *  gets a number. */
export function titleOf(scenes, scene) {
  const title = baseTitle(scene);
  const n = copyOf(scenes, scene);
  const isTwin = familyOf(scenes, scene)
    .slice(0, n - 1)
    .some((one) => baseTitle(one) === title);
  return isTwin ? `${title} (${n})` : title;
}

export const copyWords = (n) => ({ 2: "second copy", 3: "third copy" })[n] ?? `copy number ${n}`;

/** Where it came from; empty for one that was played on this phone. */
export function originWords(scenes, scene, isShort = false) {
  if (!scene.openedAt) return "";
  const n = copyOf(scenes, scene);
  const words = n > 1 ? copyWords(n).replace(/^./, (c) => c.toUpperCase()) : "From a file";
  return isShort ? words : `${words}, opened ${within(scene.openedAt)}`;
}

export const savedWords = ({ savedAt }) => (savedAt ? `Last copy: ${within(savedAt)}` : "No copy saved yet");

export function waitingWords(scene) {
  const n = waitingOf(scene);
  if (n === 0) return "";
  return n === 1 ? "1 take is not kept yet" : `${n} takes are not kept yet`;
}
