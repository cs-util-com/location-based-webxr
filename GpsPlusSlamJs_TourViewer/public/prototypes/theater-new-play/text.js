// The play as text: `Name (a note): words`, one line each, an empty line
// between two parts. Reading never throws anything away: a line that does
// not fit is kept as it was written, with the reason why.

/** A longer name is most likely a sentence with a colon in it. */
export const LONGEST_NAME = 40;

/** Why a line could not be read. */
export const WRONG = Object.freeze({
  noName: "no-name",
  noWords: "no-words",
  bracket: "bracket",
  longName: "long-name",
  notAName: "not-a-name",
});

const oneLine = (s) => s.normalize("NFC").replace(/\s+/gu, " ").trim();

/** A name as it can stand before the colon. */
export const cleanName = (name) => oneLine(name.normalize("NFC").replace(/[:：()*_`]/gu, " ")).slice(0, LONGEST_NAME).trim();
/** A note as it can stand in brackets. */
export const cleanNote = (note) => oneLine(note.replace(/[()]/gu, " "));
export const cleanWords = oneLine;

/** Two names are one figure however they are written: `KÖNIG` is `König`. */
export const nameKey = (name) => cleanName(name).toLocaleLowerCase("und");

/** Reads one line that is not empty. */
export function readLine(raw) {
  const wrong = (why) => ({ kind: "wrong", raw: raw.trim(), why });
  const colon = /[:：]/u;
  const text = raw.normalize("NFC").trim();
  // The colon after the brackets counts, not one inside of them.
  const parts = /^([^:：()]*)(?:\(([^()]*)\)\s*)?[:：](.*)$/u.exec(text);
  if (!parts) return wrong(colon.test(text) && /^[^:：]*[()]/u.test(text) ? WRONG.bracket : WRONG.noName);
  const [, before, note = "", after] = parts;
  // Text from elsewhere often has its names in bold: **King:** words.
  const isBold = /^[*_]{2}/u.test(before);
  const name = cleanName(before);
  if (!name) return wrong(WRONG.noName);
  if (oneLine(before).length > LONGEST_NAME) return wrong(WRONG.longName);
  // The hour of 10:30, the start of https://
  if (!/\p{L}/u.test(name) || after.startsWith("//")) return wrong(WRONG.notAName);
  const words = cleanWords(isBold ? after.replace(/^\s*[*_]{2}/u, "") : after);
  if (!words) return wrong(WRONG.noWords);
  return { kind: "line", name, note: cleanNote(note), words };
}

/**
 * @param {string} text
 * @returns {({ kind: "line", name: string, note: string, words: string }
 *   | { kind: "gap" } | { kind: "wrong", raw: string, why: string })[]}
 *   No gap at either end and never two in a row.
 */
export function readText(text) {
  const rows = [];
  for (const raw of text.split(/\r\n|[\n\r\u2028\u2029]/u)) {
    if (raw.trim()) rows.push(readLine(raw));
    else if (rows.length && rows.at(-1).kind !== "gap") rows.push({ kind: "gap" });
  }
  if (rows.at(-1)?.kind === "gap") rows.pop();
  return rows;
}

/** The text of rows as `readText` gives them. */
export const writeText = (rows) =>
  rows
    .map((row) => {
      if (row.kind === "gap") return "";
      if (row.kind === "wrong") return row.raw;
      return `${row.name}${row.note ? ` (${row.note})` : ""}: ${row.words}`;
    })
    .join("\n");

/** Whether two wordings sound alike: case, spaces and signs are not heard. */
export function soundsAlike(a, b) {
  const heard = (s) => (s.normalize("NFC").toLocaleLowerCase("und").match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
  return heard(a) === heard(b);
}

/** The prompt that a person carries to an app of their choice. */
export function promptFor({ names, about }) {
  const cast = names.length
    ? `The characters are: ${names.join(", ")}. Use exactly these names, and all of them.`
    : "Invent two or three characters with short names.";
  return `Write a short dialogue for a small play, about 12 lines.
${cast}
What it is about: ${oneLine(about) || "decide yourself, something light and funny"}.
Write in the language of that last sentence.

Use exactly this form, as plain text:
Name: words
Name (a short note): words

- One line for each time somebody speaks, with the name first, then a colon.
- A note in brackets is optional. It says how the line is spoken and is not read aloud.
- An empty line only where a new part begins.
- Nothing else: no title, no list signs, no bold text, no explanation.`;
}
