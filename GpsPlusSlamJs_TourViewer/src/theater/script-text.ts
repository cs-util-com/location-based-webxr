/**
 * A script as people write it, `Name: words` line by line, and the parts of a
 * play that it stands for: there and back.
 *
 * Sidecar: `script-text.ts.md`.
 */

import {
  MOST_CHARACTERS,
  MOST_LINES,
  MOST_TYPED,
  tooMuchIn,
  type ScriptLine,
  type TooMuch,
} from "./play-script";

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
  | ({ readonly kind: "refused" } & TooMuch)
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
      /** What stands alone behind it, one for each: a heading, a stage
       *  direction. Nobody says it, and it is in no part. */
      readonly nobody: readonly string[];
      /** Where each of `nobody` stands: before this line of this part. Either
       *  may be one behind the last. */
      readonly nobodyAt: readonly {
        readonly part: number;
        readonly line: number;
      }[];
      /** Rows that were taken for more words of the line above, although what
       *  is before their colon may be a name. */
      readonly doubtful: readonly {
        readonly name: string;
        readonly text: string;
      }[];
    };

/** A longer text before a colon, or one of more words, is a sentence and no
 *  name that nobody has. */
const LONGEST_NAME = 40;
const MOST_NAME_WORDS = 5;
/** Up to this length it may still be a name, and is told. */
const LONGEST_DOUBT = 80;
/** Of a longer note all brackets have to end where it does. */
const LONGEST_NOTE = 300;

const LINE_END = /\r\n|[\n\r\u0085\u2028\u2029]/;
/** Lines of only these part a script in Markdown, or are around it. */
const RULE = /^(?:(?:[-*_=]\s*){3,}|`{3,}\s*\w*)$/;
const DATE = String.raw`\d{1,4}[./-]\d{1,2}[./-]\d{2,4}`;
const TIME = String.raw`\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?: ?[ap]\.?m\b\.?)?`;
/** When a message was written, as an export of a chat begins with it; more
 *  than one, or the second would be read as a piece of the name. */
const STAMP = new RegExp(
  String.raw`(?:(?:\[(?:${DATE},? )?${TIME}\]|\[${TIME},? ${DATE}\]|${DATE},? ${TIME} [-\u2013\u2014]) ?)+`,
  "iy",
);
/** A time alone, which may as well be words. */
const CLOCK = new RegExp(
  String.raw`${TIME.replaceAll("[:.]", ":")} (?:[-\u2013\u2014] )?(?!uhr\b)`,
  "iy",
);
/** What a chat puts before a line: marks of a quote, bullets, numbers. */
const BULLETS = /(?:>\s*|[-+*•·‣\u2013\u2014]\s+|\d{1,3}[.)]\s+)+/y;
const QUOTED = /^(?:>\s*)+/;
const ONE_QUOTES = "'‘’‚‹›";
const TWO_QUOTES = `"“”„‟«»`;
const QUOTES = `${ONE_QUOTES}${TWO_QUOTES}`;
/** Bold and quotes around a name. */
const AROUND = `*_\`${QUOTES}`;

/** Marks that nobody sees. The two that join letters and emoji are taken out
 *  only where they join nothing: in Latin, Greek and Cyrillic, and beside a
 *  space or a sign. */
const INVISIBLE =
  /[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|(?<=^|[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{Z}\p{Cc}\p{Cf}])[\u200C\u200D]/gu;

/** Without the marks that nobody sees, and with one space for any others. */
export const oneLine = (text: string): string =>
  text
    .replace(INVISIBLE, "")
    .replace(/[\s\u0085]+/g, " ")
    .trim();

/** Two names with the same one are one to whoever reads them. */
export const nameKey = (name: string): string =>
  oneLine(name).normalize("NFKC").toLowerCase().normalize("NFKC");

const isAround = (c: string | undefined): boolean =>
  c !== undefined && (c === " " || AROUND.includes(c));

/** Where `line` goes on behind `what` when that is at `from`. */
function behind(what: RegExp, line: string, from = 0): number {
  what.lastIndex = from;
  return from + (what.exec(line)?.[0].length ?? 0);
}

/** Where a name at the start of `line` begins without any marks around it,
 *  however they are mixed. */
function bareStart(line: string): number {
  let at = 0;
  for (let from = -1; from !== at;) {
    from = at;
    while (isAround(line[at])) at++;
    at = behind(BULLETS, line, at);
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
  return closes(line[end]) ? end : -1;
}
const opens = (c: string | undefined): boolean => c === "(" || c === "[";
const closes = (c: string | undefined): boolean => c === ")" || c === "]";

const isColon = (c: string | undefined): boolean => c === ":" || c === "\uFF1A";

/** The figures by their names. */
interface Names {
  readonly actorIds: ReadonlyMap<string, string>;
  /** No name is longer, however its accents are written. */
  readonly longest: number;
  /** How many colons and opening brackets a name has: only with as many can a
   *  text be one. */
  readonly signs: ReadonlySet<number>;
}
const isSign = (c: string | undefined): boolean => opens(c) || isColon(c);

/** What stands for a figure in a text: its name, or its id without any. */
export const labelOf = ({ actorId, name }: Speaker): string =>
  nameKey(name) === "" ? actorId : name;

function namesOf(cast: readonly Speaker[]): Names {
  const actorIds = new Map<string, string>();
  const signs = new Set<number>();
  let longest = 0;
  for (const speaker of cast) {
    const key = nameKey(labelOf(speaker));
    if (key === "" || actorIds.has(key)) continue;
    actorIds.set(key, speaker.actorId);
    longest = Math.max(longest, key.normalize("NFD").length);
    // A sign may be stored so that it is none before it is compared.
    for (const one of [oneLine(labelOf(speaker)), key]) {
      signs.add([...one].filter(isSign).length);
    }
  }
  return { actorIds, longest, signs };
}

/** The first colon that is not within brackets. */
function plainColon(line: string): number {
  let depth = 0;
  for (let at = 0; at < line.length; at++) {
    const c = line[at];
    if (opens(c)) depth++;
    else if (closes(c)) depth = Math.max(0, depth - 1);
    else if (isColon(c) && depth === 0) return at;
  }
  return -1;
}

/** Whether `name` before the colon at `at` of `line` looks like one, although
 *  nobody has it. Of more names with a comma somebody has to have one, or it
 *  is only `maybe` one. */
function looksLikeName(
  name: string,
  line: string,
  at: number,
  { actorIds }: Names,
): "yes" | "maybe" | "no" {
  const isTimeOrLink =
    line[at + 1] === "/" || /^\d[:\uFF1A]\d/.test(line.slice(at - 1, at + 2));
  if (isTimeOrLink || name.length > LONGEST_DOUBT) return "no";
  if (!/\p{L}/u.test(name) || /[;!?"“”„«»]/.test(name)) return "no";
  const all = name.split(",");
  const isOne =
    [...name].length <= LONGEST_NAME &&
    name.split(" ").length <= MOST_NAME_WORDS &&
    (all.length === 1 || all.some((one) => actorIds.has(nameKey(one))));
  return isOne ? "yes" : "maybe";
}

/** What was put around a line: each run of one sign for bold, or one quote. */
const LAYER = new RegExp(String.raw`\*+|_+|\`+|[${QUOTES}]`, "g");
/** Not an apostrophe. */
const ONE_QUOTE = new RegExp(
  String.raw`(?<!\p{L})[${ONE_QUOTES}]|[${ONE_QUOTES}](?!\p{L})`,
  "u",
);
const TWO_QUOTE = new RegExp(`[${TWO_QUOTES}]`);

/** A line may have as many of them as letters. */
const [IS_ONE, IS_TWO] = [new Set(ONE_QUOTES), new Set(TWO_QUOTES)];
const isQuote = (layer: string): boolean =>
  IS_ONE.has(layer) || IS_TWO.has(layer);

/** What of all that can be put around a line stands in `name`, which is behind
 *  its beginning: that ends a layer. Quotes come in all pairs. */
function endsIn(name: string): (layer: string) => boolean {
  const longest = new Map<string, number>();
  for (const [run] of name.matchAll(/\*+|_+|`+/g)) {
    longest.set(run[0]!, Math.max(run.length, longest.get(run[0]!) ?? 0));
  }
  const [hasOne, hasTwo] = [ONE_QUOTE.test(name), TWO_QUOTE.test(name)];
  return (layer) => {
    if (!isQuote(layer)) return layer.length <= (longest.get(layer[0]!) ?? 0);
    return IS_ONE.has(layer) ? hasOne : hasTwo;
  };
}
/** Whether the letter `c` ends the quote that `layer` opened. */
const isQuoteEnd = (layer: string, c: string | undefined): boolean =>
  c !== undefined && (IS_ONE.has(layer) ? IS_ONE : IS_TWO).has(c);

/** `rest` behind the colon without the end of what was opened before the
 *  name: `**Ada:** Yes`, `"Ada: Yes"`, or both. There may be as many layers
 *  as letters, so the words are cut only once. */
function wordsBehind(rest: string, head: string): string {
  const words = oneLine(rest);
  const begin = bareStart(head);
  const isEnded = endsIn(head.slice(begin));
  // From the outside to the inside.
  const open = (head.slice(0, begin).match(LAYER) ?? []).filter(
    (layer) => !isEnded(layer),
  );
  let from = 0;
  let to = words.length;
  for (let layer = open.at(-1); layer !== undefined; layer = open.at(-1)) {
    if (isQuote(layer) || !words.startsWith(layer, from)) break;
    from += layer.length;
    if (words[from] === " ") from++;
    open.pop();
  }
  for (const layer of open) {
    const isEnd = isQuote(layer)
      ? isQuoteEnd(layer, words[to - 1])
      : words.endsWith(layer, to);
    if (!isEnd || to - layer.length < from) continue;
    to -= layer.length;
    if (words[to - 1] === " ") to--;
  }
  return oneLine(words.slice(from, Math.max(from, to)));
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
  /** The last note that has a name before it: of two names of which one begins
   *  with the other the longer one counts. */
  let note: { readonly by: Known; readonly at: number } | null = null;
  /** Where first all its brackets end. */
  let closesAt = -1;
  /** The brackets of the note that are open. */
  let depth = 0;
  let signs = 0;
  for (let at = 0; at < line.length; at++) {
    const c = line[at]!;
    const mayEnd = isSign(c) && names.signs.has(signs++);
    const named = mayEnd ? knownBefore(line, bareFrom, at, names) : null;
    if (opens(c)) {
      if (named) [note, closesAt, depth] = [{ by: named, at }, -1, 0];
      depth++;
    } else if (closes(c)) {
      depth = Math.max(0, depth - 1);
      if (closesAt < 0 && depth === 0) closesAt = at;
    }
    if (!isColon(c)) continue;
    const end = named ? -1 : noteEnd(line, at);
    const isNote =
      end >= 0 &&
      note !== null &&
      (at - note.at < LONGEST_NOTE || closesAt === end);
    const known = named ?? (isNote ? note!.by : null);
    if (known === null) {
      // What is behind a colon outside of all brackets are words.
      if (depth === 0) note = null;
      continue;
    }
    const rest = line.slice(at + 1);
    const words = isNote ? oneLine(line.slice(note!.at + 1, end)) : "";
    return {
      actorId: known.actorId,
      text: known.isPlain
        ? oneLine(rest)
        : wordsBehind(rest, line.slice(0, at)),
      ...(words !== "" && { note: words }),
    };
  }
  return null;
}

/** `line` when it begins with something that looks like a name; `isSure` when
 *  it is taken for one. */
function unknownIn(
  line: string,
  names: Names,
): { readonly line: ReadLine & { name: string }; isSure: boolean } | null {
  const at = plainColon(line);
  if (at < 0) return null;
  const end = noteEnd(line, at);
  const open = end < 0 ? -1 : 1 + line.slice(1, end).search(/[([]/);
  const name = line.slice(bareStart(line), bareEnd(line, open < 1 ? at : open));
  const looks = looksLikeName(name, line, at, names);
  if (looks === "no") return null;
  const text = wordsBehind(line.slice(at + 1), line.slice(0, at));
  const note = open < 1 ? "" : oneLine(line.slice(open + 1, end));
  return {
    line: { actorId: null, name, text, ...(note !== "" && { note }) },
    isSure: looks === "yes",
  };
}

interface Row {
  readonly said: ReadLine | null;
  /** A message of its own, whoever wrote it. */
  readonly isStamped: boolean;
  readonly doubtful: { readonly name: string; readonly text: string } | null;
}

function rowIn(line: string, names: Names): Row {
  const plain = line.slice(behind(BULLETS, line));
  const known = (one: string): ReadLine | null =>
    knownIn(one, names, false) ??
    knownIn(one.slice(behind(BULLETS, one)), names, true);
  const said = known(line);
  if (said) return { said, isStamped: false, doubtful: null };
  const stampS = behind(STAMP, plain);
  const words = plain.slice(stampS || behind(CLOCK, plain));
  const behindTime = words === plain ? null : known(words);
  const unknown = behindTime ? null : unknownIn(words, names);
  // A time before no name is one of the words.
  const other = unknown?.isSure === true ? unknown.line : null;
  return {
    said: behindTime ?? other,
    isStamped: stampS > 0,
    doubtful:
      unknown && other === null
        ? { name: unknown.line.name, text: unknown.line.text }
        : null,
  };
}

/** The parts that `text` stands for, or why it is not read. */
export function scriptIn(
  text: string,
  cast: readonly Speaker[],
): ScriptReading {
  if (text.length > MOST_TYPED) {
    const [has, most] = [text.length, MOST_CHARACTERS];
    return { kind: "refused", tooMany: "characters", has, most };
  }
  const rows = text.split(LINE_END);
  const names = namesOf(cast);
  /** The parts, each line with the rows that go on with it: joined at the end,
   *  since each joining reads all words anew. */
  const parts: { one: ReadLine; rows: string[] }[][] = [];
  const unknown = new Map<string, { name: string; lines: number }>();
  const before: string[] = [];
  const nobody: { rows: string[]; at: { part: number; line: number } }[] = [];
  const doubtful: { name: string; text: string }[] = [];
  let isNewPart = true;
  /** To what a row without a name belongs: a line, or what nobody says. */
  let open: { readonly rows: string[]; readonly isSaid: boolean } | null = null;
  for (const row of rows) {
    const line = oneLine(row);
    const words = oneLine(line.replace(QUOTED, ""));
    if (words === "" || RULE.test(words)) {
      [isNewPart, open] = [true, null];
      continue;
    }
    const { said, isStamped, doubtful: doubt } = rowIn(line, names);
    if (said === null) {
      if (open === null || isStamped) {
        open = { rows: parts.length === 0 ? before : [], isSaid: false };
        const at = isNewPart
          ? { part: parts.length, line: 0 }
          : { part: parts.length - 1, line: parts.at(-1)!.length };
        if (open.rows !== before) nobody.push({ rows: open.rows, at });
      }
      open.rows.push(words);
      if (open.isSaid && doubt) doubtful.push(doubt);
      continue;
    }
    if (said.actorId === null) {
      const key = nameKey(said.name);
      const { name, lines } = unknown.get(key) ?? { name: said.name, lines: 0 };
      unknown.set(key, { name, lines: lines + 1 });
    }
    open = { rows: said.text === "" ? [] : [said.text], isSaid: true };
    const one = { one: said, rows: open.rows };
    if (isNewPart) parts.push([one]);
    else parts.at(-1)!.push(one);
    isNewPart = false;
  }
  const read = parts.map((lines) => ({
    lines: lines.map(({ one, rows: all }) => ({ ...one, text: all.join(" ") })),
  }));
  const loose = [before, ...nobody.map((one) => one.rows)]
    .filter((one) => one.length > 0)
    .map((one) => ({ text: one.join(" ") }));
  const tooMuch = tooMuchIn([...read.flatMap(({ lines }) => lines), ...loose]);
  if (tooMuch) return { kind: "refused", ...tooMuch };
  return {
    kind: "read",
    parts: read,
    unknown: [...unknown.values()],
    before: before.join(" "),
    nobody: nobody.map((one) => one.rows.join(" ")),
    nobodyAt: nobody.map(({ at }) => at),
    doubtful,
  };
}

/** The parts as text. Whoever is not in the cast has the id for a name. */
export function textOf(
  parts: readonly ReadPart[],
  cast: readonly Speaker[],
): string {
  const names = namesOf(cast);
  const labels = new Map(cast.map((one) => [one.actorId, labelOf(one)]));
  const lineOf = (line: ReadLine): string => {
    const name = oneLine(
      line.actorId === null
        ? line.name
        : (labels.get(line.actorId) ?? line.actorId),
    );
    const note = oneLine(line.note ?? "");
    // Somebody else may have the name with this note behind it.
    const isOther = (head: string): boolean => {
      const read = knownIn(`${head}:`, names, false);
      return !!read && read.actorId !== names.actorIds.get(nameKey(name));
    };
    const heads = [`(${note})`, `( ${note} )`, `[${note}]`, `[ ${note} ]`].map(
      (one) => `${name} ${one}`,
    );
    const head =
      note === ""
        ? name
        : (heads.find((one) => !isOther(one)) ?? `${name} ( ${note} )`);
    return `${head}: ${oneLine(line.text)}`.trim();
  };
  return parts
    .filter(({ lines }) => lines.length > 0)
    .map(({ lines }) => lines.map(lineOf).join("\n"))
    .join("\n\n");
}

/** The rows of a text, and what ends each of them. */
const ROWS = new RegExp(`(${LINE_END.source})`);

/** `text` with `name` in place of what the actor is called in `cast`, wherever
 *  a line of theirs begins with it. All else stays as it was written, as far
 *  as that is still read the same. */
export function renamedIn(
  text: string,
  cast: readonly Speaker[],
  actorId: string,
  name: string,
): string {
  const known = cast.find((one) => one.actorId === actorId);
  if (known === undefined) return text;
  const others = cast.filter((one) => one !== known);
  const now = [{ actorId, name }, ...others];
  const [before, after] = [namesOf(cast), namesOf(now)];
  const words = oneLine(labelOf(known)).split(" ");
  const old = new RegExp(
    words
      .map((one) => one.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"))
      .join("\\s+"),
    "iu",
  );
  const renamed = (row: string): string => {
    const { said } = rowIn(oneLine(row), before);
    if (said === null || said.actorId !== actorId) return row;
    const next = row.replace(old, () => name);
    const { said: again } = rowIn(oneLine(next), after);
    const isSame =
      again?.actorId === actorId &&
      again.text === said.text &&
      again.note === said.note;
    return isSame ? next : textOf([{ lines: [said] }], now);
  };
  // Every other one is the end of a row.
  return text
    .split(ROWS)
    .map((row, i) => (i % 2 === 0 ? renamed(row) : row))
    .join("");
}
