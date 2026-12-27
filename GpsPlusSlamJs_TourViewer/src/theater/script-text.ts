/**
 * A script as people write it, `Name: words` line by line, and the parts of a
 * play that it stands for: there and back.
 *
 * Sidecar: `script-text.ts.md`.
 */

import { MOST_CHARACTERS, MOST_LINES, type ScriptLine } from "./play-script";

export { MOST_CHARACTERS, MOST_LINES };

/** Whoever can speak. */
export interface Speaker {
  readonly actorId: string;
  readonly name: string;
}

/** A line as it was read: it has no id yet. */
export type ReadLine = Pick<ScriptLine, "text" | "note"> &
  (
    | { readonly actorId: string }
    /** Nobody has the name before its colon. */
    | { readonly actorId: null; readonly name: string }
  );
export interface ReadPart {
  readonly lines: readonly ReadLine[];
}

export type ScriptReading =
  | {
      readonly kind: "refused";
      readonly tooMany: "lines" | "characters";
      readonly has: number;
      readonly most: number;
    }
  | {
      readonly kind: "read";
      /** None is empty. */
      readonly parts: readonly ReadPart[];
      /** Each name that nobody has, as it was written first, and how many
       *  lines it says. */
      readonly unknown: readonly {
        readonly name: string;
        readonly lines: number;
      }[];
      /** What stands before the first name: nobody says it, and it is in no
       *  part. Empty when there is nothing. */
      readonly before: string;
    };

/** A longer text before a colon, or one of more words, is a sentence and no
 *  name that nobody has. */
const LONGEST_NAME = 40;
const MOST_NAME_WORDS = 3;
/** Nobody's name and note together are longer. */
const LONGEST_HEAD = 300;

const LINE_END = /\r\n|[\n\r\u0085\u2028\u2029]/;
/** Lines of only these part a script in Markdown. */
const RULE = /^(?:[-*_=]\s*){3,}$/;
/** What a chat puts before a line: marks of a quote, bullets, numbers. */
const BULLETS = /(?:>\s*|[-+*•·‣\u2013\u2014]\s+|\d{1,3}[.)]\s+)+/y;
const QUOTED = /^(?:>\s*)+/;
const QUOTES = `"'“”„‟«»‘’‚‹›`;
/** Bold and quotes around a name. */
const AROUND = `*_\`${QUOTES}`;

export const oneLine = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

/** Two names that differ in nothing else are the same. */
export const nameKey = (name: string): string =>
  oneLine(name).normalize("NFC").toLowerCase().normalize("NFC");

const isAround = (c: string | undefined): boolean =>
  c !== undefined && (c === " " || AROUND.includes(c));

/** Where `line` begins behind its bullets. */
function behindBullets(line: string, from = 0): number {
  BULLETS.lastIndex = from;
  return from + (BULLETS.exec(line)?.[0].length ?? 0);
}

/** Where a name at the start of `line` begins without any marks around it,
 *  however they are mixed. */
function bareStart(line: string): number {
  let at = 0;
  for (let from = -1; from !== at;) {
    from = at;
    while (isAround(line[at])) at++;
    at = behindBullets(line, at);
  }
  return at;
}

/** Where what stands in `line` before `end` ends without marks behind it. */
function bareEnd(line: string, end: number): number {
  let to = end;
  while (to > 0 && isAround(line[to - 1])) to--;
  return to;
}

/** The bracket that ends a note right before the colon at `at`, or -1. */
function noteEnd(line: string, at: number): number {
  const end = bareEnd(line, at) - 1;
  return line[end] === ")" ? end : -1;
}

/** The figures by their names. */
interface Names {
  readonly actorIds: ReadonlyMap<string, string>;
  /** No name is longer, however its accents are written. */
  readonly longest: number;
}

function namesOf(cast: readonly Speaker[]): Names {
  const actorIds = new Map<string, string>();
  let longest = 0;
  for (const { actorId, name } of cast) {
    const key = nameKey(name);
    if (key === "" || actorIds.has(key)) continue;
    actorIds.set(key, actorId);
    longest = Math.max(longest, key.normalize("NFD").length);
  }
  return { actorIds, longest };
}

/** The first colon that is not within brackets. */
function plainColon(line: string): number {
  let depth = 0;
  for (let at = 0; at < Math.min(line.length, LONGEST_HEAD); at++) {
    const c = line[at];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === ":" && depth === 0) return at;
  }
  return -1;
}

/** Whether `name` before the colon at `at` of `line` looks like one, although
 *  nobody has it. */
function looksLikeName(name: string, line: string, at: number): boolean {
  const isTimeOrLink =
    line[at + 1] === "/" || /^\d:\d/.test(line.slice(at - 1, at + 2));
  return (
    !isTimeOrLink &&
    /\p{L}/u.test(name) &&
    !/[,;!?"“”„«»]/.test(name) &&
    [...name].length <= LONGEST_NAME &&
    name.split(" ").length <= MOST_NAME_WORDS
  );
}

/** `rest` behind the colon without the end of what was opened before the
 *  name: `**Ada:** Yes`, or `"Ada: Yes"`. */
function wordsBehind(rest: string, head: string): string {
  const words = oneLine(rest);
  const open = head.trim();
  const bold = /^[*_`]+/.exec(open)?.[0] ?? "";
  if (bold !== "" && !open.includes(bold, bold.length)) {
    if (words.startsWith(bold)) return oneLine(words.slice(bold.length));
    if (words.endsWith(bold)) return oneLine(words.slice(0, -bold.length));
  }
  const isQuote = (c: string | undefined): boolean =>
    c !== undefined && QUOTES.includes(c);
  const isWhole =
    isQuote(open[0]) &&
    ![...open.slice(1)].some(isQuote) &&
    isQuote(words.at(-1));
  return isWhole ? oneLine(words.slice(0, -1)) : words;
}

interface Known {
  readonly actorId: string;
  /** It is the name with nothing around it. */
  readonly isPlain: boolean;
}

/** Whoever has the name that `line` begins with and that ends before `end`;
 *  also without the marks around it when `bareFrom` says where it begins
 *  then. */
function knownBefore(
  line: string,
  bareFrom: number | null,
  end: number,
  { actorIds, longest }: Names,
): Known | null {
  const actorOf = (from: number, to: number): string | undefined =>
    // A space may be left at the end.
    to - from > longest + 1
      ? undefined
      : actorIds.get(nameKey(line.slice(from, to)));
  const asIs = actorOf(0, end);
  if (asIs !== undefined) return { actorId: asIs, isPlain: true };
  if (bareFrom === null) return null;
  const bare = actorOf(bareFrom, bareEnd(line, end));
  return bare === undefined ? null : { actorId: bare, isPlain: false };
}

/** `line` when it begins with a name that somebody has; `isBare`: also with
 *  marks around the name. */
function knownIn(line: string, names: Names, isBare: boolean): ReadLine | null {
  const bareFrom = isBare ? bareStart(line) : null;
  /** The first bracket that has a name before it. */
  let note: (Known & { readonly at: number }) | null = null;
  const most = Math.min(line.length, LONGEST_HEAD);
  for (let at = 0; at < most; at++) {
    if (line[at] === "(" && note === null) {
      const known = knownBefore(line, bareFrom, at, names);
      if (known) note = { ...known, at };
    }
    if (line[at] !== ":") continue;
    const whole = knownBefore(line, bareFrom, at, names);
    const end = whole || note === null ? -1 : noteEnd(line, at);
    const known = whole ?? (end > 0 ? note : null);
    if (known === null) continue;
    const rest = line.slice(at + 1);
    const words = whole || note === null ? "" : line.slice(note.at + 1, end);
    return {
      actorId: known.actorId,
      text: known.isPlain
        ? oneLine(rest)
        : wordsBehind(rest, line.slice(0, at)),
      ...(oneLine(words) !== "" && { note: oneLine(words) }),
    };
  }
  return null;
}

/** `line` when it begins with something that looks like a name. */
function unknownIn(line: string): ReadLine | null {
  const at = plainColon(line);
  if (at < 0) return null;
  const end = noteEnd(line, at);
  const open = end < 0 ? -1 : line.slice(0, end).indexOf("(", 1);
  const name = line.slice(bareStart(line), bareEnd(line, open < 0 ? at : open));
  if (!looksLikeName(name, line, at)) return null;
  const text = wordsBehind(line.slice(at + 1), line.slice(0, at));
  const note = open < 0 ? "" : oneLine(line.slice(open + 1, end));
  return { actorId: null, name, text, ...(note !== "" && { note }) };
}

function lineIn(line: string, names: Names): ReadLine | null {
  const plain = line.slice(behindBullets(line));
  return (
    knownIn(line, names, false) ??
    knownIn(plain, names, true) ??
    unknownIn(plain)
  );
}

/** The parts that `text` stands for, or why it is not read. */
export function scriptIn(
  text: string,
  cast: readonly Speaker[],
): ScriptReading {
  if (text.length > MOST_CHARACTERS) {
    const [has, most] = [text.length, MOST_CHARACTERS];
    return { kind: "refused", tooMany: "characters", has, most };
  }
  const rows = text.replace(/^\uFEFF/, "").split(LINE_END);
  if (rows.length > MOST_LINES) {
    const [has, most] = [rows.length, MOST_LINES];
    return { kind: "refused", tooMany: "lines", has, most };
  }
  const names = namesOf(cast);
  /** The parts, each line with the rows that go on with it: joined at the end,
   *  since each joining reads all words anew. */
  const parts: { one: ReadLine; rows: string[] }[][] = [];
  const unknown = new Map<string, { name: string; lines: number }>();
  const before: string[] = [];
  let isNewPart = true;
  for (const row of rows) {
    const line = oneLine(row);
    const words = oneLine(line.replace(QUOTED, ""));
    if (words === "" || RULE.test(words)) {
      isNewPart = true;
      continue;
    }
    const read = lineIn(line, names);
    const last = parts.at(-1);
    if (read === null) {
      (last?.at(-1)?.rows ?? before).push(words);
      continue;
    }
    if (read.actorId === null) {
      const key = nameKey(read.name);
      const { name, lines } = unknown.get(key) ?? { name: read.name, lines: 0 };
      unknown.set(key, { name, lines: lines + 1 });
    }
    const said = { one: read, rows: read.text === "" ? [] : [read.text] };
    if (isNewPart || last === undefined) parts.push([said]);
    else last.push(said);
    isNewPart = false;
  }
  return {
    kind: "read",
    parts: parts.map((lines) => ({
      lines: lines.map(({ one, rows: all }) => ({
        ...one,
        text: all.join(" "),
      })),
    })),
    unknown: [...unknown.values()],
    before: before.join(" "),
  };
}

/** The parts as text. Whoever is not in the cast has the id for a name. */
export function textOf(
  parts: readonly ReadPart[],
  cast: readonly Speaker[],
): string {
  const names = new Map(cast.map(({ actorId, name }) => [actorId, name]));
  const lineOf = (line: ReadLine): string => {
    const name =
      line.actorId === null
        ? line.name
        : (names.get(line.actorId) ?? line.actorId);
    const note = oneLine(line.note ?? "");
    const head = note === "" ? oneLine(name) : `${oneLine(name)} (${note})`;
    return `${head}: ${oneLine(line.text)}`.trim();
  };
  return parts
    .filter(({ lines }) => lines.length > 0)
    .map(({ lines }) => lines.map(lineOf).join("\n"))
    .join("\n\n");
}
