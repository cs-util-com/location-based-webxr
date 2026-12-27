/**
 * Which line of one list is which line of another one that was made of it by
 * an edit: by its words first, and by its place only where that is no guess.
 *
 * Sidecar: `script-pairs.ts.md`.
 */

import { oneLine } from "./script-text";

export interface Spoken {
  readonly who: string;
  readonly text: string;
}

/** Anywhere in the text a line has to have more than so much of the words. */
const ALIKE = 0.5;
/** Between the same neighbours less is enough, */
const ALIKE_HERE = 0.3;
/** or so much of the pairs of letters: a slip of the pen. */
const SPELT_ALIKE = 0.5;
/** So many old lines are compared with a new one, beginning with those that
 *  share its rarest words. */
const MOST_COMPARED = 64;
/** Between two neighbours letters are compared only for so many pairs. */
const MOST_PAIRS_HERE = 2500;

/** Words, without case and signs. Scripts that write no spaces have a word for
 *  each sign, also for one that they share, as the long vowel of Japanese; so
 *  no number or name before such a sign makes one word of all behind it. */
const WORD =
  /(?=[\p{L}\p{M}\p{N}])[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]|(?:(?![\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}])[\p{L}\p{M}\p{N}])+/gu;

type Counts = ReadonlyMap<string, number>;

interface Line {
  readonly who: string;
  /** Speaker and text. */
  readonly exact: string;
  /** Speaker and words. */
  readonly loose: string;
  readonly words: Counts;
  /** How many words. */
  readonly size: number;
}

function countsOf(all: readonly string[]): Counts {
  const counts = new Map<string, number>();
  for (const one of all) counts.set(one, (counts.get(one) ?? 0) + 1);
  return counts;
}

function lineOf({ who, text }: Spoken): Line {
  const plain = oneLine(text).normalize("NFC");
  const words = plain.toLowerCase().normalize("NFC").match(WORD) ?? [];
  return {
    who,
    exact: JSON.stringify([who, plain]),
    loose: JSON.stringify([who, words.length === 0 ? plain : words.join(" ")]),
    words: countsOf(words),
    size: words.length,
  };
}

function addTo(all: Map<string, number[]>, key: string, place: number): void {
  const places = all.get(key);
  if (places) places.push(place);
  else all.set(key, [place]);
}

/** At most `most` of `places`, which are in their order, around `at`. */
function nearestOf(
  places: readonly number[],
  at: number,
  most: number,
): readonly number[] {
  if (places.length <= most) return places;
  const next = places.findIndex((i) => i >= at);
  const middle = (next < 0 ? places.length : next) - Math.floor(most / 2);
  const from = Math.max(0, Math.min(middle, places.length - most));
  return places.slice(from, from + most);
}

/** How much of `a` and `b`, with `sizeA` and `sizeB` items, is in both: 0 to
 *  1. */
function shareOf(a: Counts, sizeA: number, b: Counts, sizeB: number): number {
  const [few, many] = a.size < b.size ? [a, b] : [b, a];
  let both = 0;
  for (const [one, n] of few) both += Math.min(n, many.get(one) ?? 0);
  return both === 0 ? 0 : (2 * both) / (sizeA + sizeB);
}

const alike = (a: Line, b: Line): number =>
  shareOf(a.words, a.size, b.words, b.size);

/** The pairs of letters of the words. */
function lettersOf({ words }: Line): { counts: Counts; size: number } {
  const all = [...words.keys()].flatMap((word) => {
    const letters = [" ", ...word, " "];
    return letters.slice(1).map((c, i) => `${letters[i]}${c}`);
  });
  return { counts: countsOf(all), size: all.length };
}

/** Pairs of equal keys in the order of both lists, as many as there are:
 *  for each of `now` the place in `old`, or -1. */
function inOrder(old: readonly string[], now: readonly string[]): number[] {
  const width = now.length + 1;
  const most = new Uint16Array((old.length + 1) * width);
  for (let i = old.length - 1; i >= 0; i--) {
    for (let n = now.length - 1; n >= 0; n--) {
      most[i * width + n] =
        old[i] === now[n]
          ? most[(i + 1) * width + n + 1]! + 1
          : Math.max(most[(i + 1) * width + n]!, most[i * width + n + 1]!);
    }
  }
  const found = now.map(() => -1);
  for (let [i, n] = [0, 0]; i < old.length && n < now.length;) {
    if (old[i] === now[n]) found[n++] = i++;
    else if (most[(i + 1) * width + n]! >= most[i * width + n + 1]!) i++;
    else n++;
  }
  return found;
}

interface Pairing {
  readonly old: readonly Line[];
  readonly now: readonly Line[];
  /** For each new line the place of the old one, or -1. */
  readonly found: number[];
  readonly isTaken: boolean[];
}
/** Places in both lists. */
interface Gap {
  readonly old: readonly number[];
  readonly now: readonly number[];
}
interface Likeness {
  readonly n: number;
  readonly i: number;
  readonly share: number;
}
type Key = "exact" | "loose";

function pair({ found, isTaken }: Pairing, n: number, i: number): void {
  if (found[n] !== -1 || isTaken[i]) return;
  found[n] = i;
  isTaken[i] = true;
}

/** The most alike first; of equal ones the nearer. */
function pairBest(pairing: Pairing, all: Likeness[]): void {
  const far = ({ n, i }: Likeness): number => Math.abs(i - n);
  all.sort((a, b) => b.share - a.share || far(a) - far(b) || a.n - b.n);
  for (const { n, i } of all) pair(pairing, n, i);
}

function freeOld({ old, isTaken }: Pairing, from = 0, to = old.length) {
  const free: number[] = [];
  for (let i = from; i < to; i++) if (!isTaken[i]) free.push(i);
  return free;
}

/** Every stretch of free new lines, with the free old ones between the same
 *  neighbours. The start and the end of the script are neighbours too. */
function gapsOf(pairing: Pairing): Gap[] {
  const { old, found } = pairing;
  const gaps: Gap[] = [];
  for (let n = 0; n < found.length; n++) {
    if (found[n] !== -1) continue;
    const now: number[] = [];
    const from = n === 0 ? 0 : found[n - 1]! + 1;
    while (n < found.length && found[n] === -1) now.push(n++);
    const to = n === found.length ? old.length : found[n]!;
    gaps.push({ old: freeOld(pairing, from, to), now });
  }
  return gaps;
}

/** Equal lines between the same neighbours, in their order. */
function pairInOrder(pairing: Pairing, key: Key): void {
  for (const { old, now } of gapsOf(pairing)) {
    const places = inOrder(
      old.map((i) => pairing.old[i]![key]),
      now.map((n) => pairing.now[n]![key]),
    );
    places.forEach((place, k) => {
      if (place !== -1) pair(pairing, now[k]!, old[place]!);
    });
  }
}

/** Equal lines anywhere: each gets the nearest one that is free. */
function pairMoved(pairing: Pairing, key: Key): void {
  const free = new Map<string, number[]>();
  for (const i of freeOld(pairing)) addTo(free, pairing.old[i]![key], i);
  pairing.now.forEach((line, n) => {
    const places = pairing.found[n] === -1 ? free.get(line[key]) : undefined;
    if (places === undefined || places.length === 0) return;
    const far = (i: number): number => Math.abs(i - n);
    const nearest = places.reduce((a, b) => (far(b) < far(a) ? b : a));
    places.splice(places.indexOf(nearest), 1);
    pair(pairing, n, nearest);
  });
}

/** Lines with most of their words in common, wherever they are. */
function pairAlike(pairing: Pairing): void {
  const having = new Map<string, number[]>();
  const keyOf = ({ who }: Line, word: string): string => `${word} ${who}`;
  for (const i of freeOld(pairing)) {
    const line = pairing.old[i]!;
    for (const word of line.words.keys()) addTo(having, keyOf(line, word), i);
  }
  const all: Likeness[] = [];
  pairing.now.forEach((line, n) => {
    if (pairing.found[n] !== -1) return;
    const lists = [...line.words.keys()]
      .flatMap((word) => [having.get(keyOf(line, word)) ?? []])
      .sort((a, b) => a.length - b.length);
    const compared = new Set<number>();
    for (const places of lists) {
      const left = MOST_COMPARED - compared.size;
      if (left <= 0) break;
      for (const i of nearestOf(places, n, left)) compared.add(i);
    }
    for (const i of compared) {
      const share = alike(pairing.old[i]!, line);
      if (share > ALIKE) all.push({ n, i, share });
    }
  });
  pairBest(pairing, all);
}

/** Lines that are a little alike, between the same neighbours. */
function pairAlikeHere(pairing: Pairing): void {
  const all: Likeness[] = [];
  for (const { old, now } of gapsOf(pairing)) {
    if (old.length * now.length > MOST_PAIRS_HERE) continue;
    const letters = old.map((i) => lettersOf(pairing.old[i]!));
    for (const n of now) {
      const line = pairing.now[n]!;
      const own = lettersOf(line);
      old.forEach((i, k) => {
        const was = pairing.old[i]!;
        if (was.who !== line.who) return;
        const inWords = alike(was, line);
        const { counts, size } = letters[k]!;
        const inLetters = shareOf(counts, size, own.counts, own.size);
        if (inWords >= ALIKE_HERE || inLetters >= SPELT_ALIKE) {
          all.push({ n, i, share: Math.max(inWords, inLetters) });
        }
      });
    }
  }
  pairBest(pairing, all);
}

/** A line with quite other words, when its speaker has only this one between
 *  the same neighbours, before and now. */
function pairByPlace(pairing: Pairing): void {
  for (const { old, now } of gapsOf(pairing)) {
    const oldBy = new Map<string, number[]>();
    const nowBy = new Map<string, number[]>();
    for (const i of old) addTo(oldBy, pairing.old[i]!.who, i);
    for (const n of now) addTo(nowBy, pairing.now[n]!.who, n);
    for (const [who, [n, ...more]] of nowBy) {
      const [i, ...others] = oldBy.get(who) ?? [];
      if (i === undefined || more.length + others.length > 0) continue;
      pair(pairing, n!, i);
    }
  }
}

/** For each of `now` the place of the same line in `old`, or -1. No place is
 *  there twice. */
export function pairsOf(
  old: readonly Spoken[],
  now: readonly Spoken[],
): readonly number[] {
  const pairing: Pairing = {
    old: old.map(lineOf),
    now: now.map(lineOf),
    found: now.map(() => -1),
    isTaken: old.map(() => false),
  };
  for (const key of ["exact", "loose"] as const) {
    pairInOrder(pairing, key);
    pairMoved(pairing, key);
  }
  pairAlike(pairing);
  pairAlikeHere(pairing);
  pairByPlace(pairing);
  return pairing.found;
}
