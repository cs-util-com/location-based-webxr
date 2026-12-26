// How long a line takes to say, and when each of its words is due. Pure.

/** Groups of vowels a second, until the person's own rate is known. */
export const BASE_RATE = 6;
/** So many own lines make a rate. */
const LINES_FOR_RATE = 3;
/** A "(pause)" without a number, seconds. */
const PAUSE_S = 1;
/** Slower or faster than this nobody speaks a whole line. */
const SPOKEN = { least: 1.5, most: 10 };

const PAUSE = /\(pause(?:\s+([\d.]+))?\)/gi;
const VOWELS = /[aeiouyäöüàáâèéêìíîòóôùúû]+/gi;

const withoutPauses = (text) => text.replace(PAUSE, " ");
const splitWords = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const soundsOfWord = (word) => Math.max(1, word.match(VOWELS)?.length ?? 0);

/** Groups of vowels in `text`; a word without a vowel counts as one. */
export function countSounds(text) {
  return splitWords(withoutPauses(text)).reduce((sum, w) => sum + soundsOfWord(w), 0);
}

/** The written pauses of a line, seconds. */
export function pausesS(text) {
  return [...text.matchAll(PAUSE)].reduce((sum, m) => sum + Number(m[1] ?? PAUSE_S), 0);
}

/** The whole line, seconds: its groups of vowels at `rate`, plus its pauses. */
export function secondsOf(text, rate = BASE_RATE) {
  return countSounds(text) / rate + pausesS(text);
}

/** The words and pauses of a line in their order, each with the time it is
 *  due, seconds from the start of the line. */
export function wordsOf(text, rate = BASE_RATE) {
  let at = 0;
  const pieces = text.replace(PAUSE, (_, s) => ` \u0000${s ?? PAUSE_S} `).split(/\s+/);
  return pieces.filter(Boolean).flatMap((piece) => {
    const isPause = piece.startsWith("\u0000");
    // A dash that stands alone is shown with no time of its own.
    if (!isPause && splitWords(piece).length === 0) return [];
    const fromS = at;
    at += isPause ? Number(piece.slice(1)) : soundsOfWord(piece) / rate;
    return [{ text: isPause ? "(pause)" : piece, isPause, fromS, toS: at }];
  });
}

const spoken = (samples) =>
  samples.filter(({ sounds, seconds }) => seconds > 0 && sounds / seconds >= SPOKEN.least && sounds / seconds <= SPOKEN.most);

/** Whether `samples` are enough to know this person's own rate. */
export const isRateKnown = (samples) => spoken(samples).length >= LINES_FOR_RATE;

/** Groups of vowels a second of this person, from own lines as they were
 *  spoken: `{ sounds, seconds }`, written pauses taken out. */
export function rateOf(samples) {
  if (!isRateKnown(samples)) return BASE_RATE;
  const sum = (key) => spoken(samples).reduce((total, s) => total + s[key], 0);
  return sum("sounds") / sum("seconds");
}
