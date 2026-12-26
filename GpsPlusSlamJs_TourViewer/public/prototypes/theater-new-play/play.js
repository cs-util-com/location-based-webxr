// A play that is being prepared: its figures and its text. Every function
// takes a play and gives back a new one; nothing here knows of a page.
//
// A line belongs to a figure by the figure's id, so a new name is a new name
// everywhere. A line keeps its own id for good, because a voice that was
// recorded for it hangs on that id.
import { cleanName, cleanNote, cleanWords, nameKey, readLine, readText, soundsAlike, writeText } from "./text.js";

export const PERSON_M = 1.7;
export const HEIGHT = Object.freeze({ min: 0.2, max: 2.6 });

export const emptyPlay = () => ({ title: "", figures: [], rows: [], next: 1 });

const newId = (play, letter) => [`${letter}${play.next}`, { ...play, next: play.next + 1 }];
export const figureOf = (play, id) => play.figures.find((f) => f.id === id);
export const figureNamed = (play, name) => play.figures.find((f) => nameKey(f.name) === nameKey(name) && f.name);
export const linesOf = (play, id) => play.rows.filter((r) => r.kind === "line" && r.who === id);

/** `pic` and `back` name a picture that the page keeps; null is none yet.
 *  `neckAt` is where a person put the neck, a part of the picture's height;
 *  null leaves it to the outline. */
export function addFigure(play, what = {}) {
  const [id, next] = newId(play, "f");
  const figure = { id, name: "", pic: null, back: null, heightM: PERSON_M, neckAt: null, talk: "nod", fromText: false, ...what };
  return { ...next, figures: [...next.figures, { ...figure, name: cleanName(figure.name) }] };
}

/** `name`, or with a number when somebody has it already. */
export function freeName(play, name) {
  for (let n = 1; ; n++) {
    const free = n === 1 ? cleanName(name) : `${cleanName(name).slice(0, 36)} ${n}`;
    if (!figureNamed(play, free)) return free;
  }
}

/** Who speaks needs a name, or the text could not say who it is. */
const withName = (play, id) => (figureOf(play, id).name ? play : changeFigure(play, id, { name: freeName(play, "Somebody") }));

/** A name that another figure has is not taken over, and who speaks keeps a
 *  name: the play stays as it is. */
export function changeFigure(play, id, change) {
  const patch = { ...change, fromText: false };
  if (patch.name !== undefined) {
    patch.name = cleanName(patch.name);
    const other = figureNamed(play, patch.name);
    if ((other && other.id !== id) || (!patch.name && linesOf(play, id).length)) return play;
  }
  if (patch.heightM !== undefined) patch.heightM = Math.min(HEIGHT.max, Math.max(HEIGHT.min, patch.heightM));
  return { ...play, figures: play.figures.map((f) => (f.id === id ? { ...f, ...patch } : f)) };
}

/** Its lines stay, with nobody who says them. */
export function removeFigure(play, id) {
  return {
    ...play,
    figures: play.figures.filter((f) => f.id !== id),
    rows: play.rows.map((r) =>
      r.kind === "line" && r.who === id
        ? { id: r.id, kind: "wrong", raw: `${r.note ? `(${r.note}) ` : ""}${r.words}`, why: "left", ...(r.take && { take: r.take }) }
        : r,
    ),
  };
}

/** The rows as `text.js` writes them. */
const toPlain = (play) => play.rows.map((r) => (r.kind === "line" ? { ...r, name: figureOf(play, r.who)?.name || "?" } : r));
export const textOf = (play) => writeText(toPlain(play));

const same = (a, b) =>
  a.kind === b.kind && (a.kind === "wrong" ? a.raw === b.raw : nameKey(a.name) === nameKey(b.name) && a.note === b.note && a.words === b.words);

/** How much two lines have in common, 0 to 1. */
function likeness(a, b) {
  const wordsOf = (r) => new Set((r.words ?? r.raw).toLocaleLowerCase("und").match(/[\p{L}\p{N}]+/gu) ?? []);
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  const isSameName = a.kind === "line" && b.kind === "line" && nameKey(a.name) === nameKey(b.name);
  return (2 * both) / Math.max(1, x.size + y.size) + (isSameName ? 0.25 : 0);
}

/** Pairs `[old, new]` of places that are the same line, in order. */
function longestCommon(olds, news) {
  const [n, m] = [olds.length, news.length];
  const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i][j] = same(olds[i], news[j]) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (same(olds[i], news[j])) pairs.push([i++, j++]);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Which old line each new one is: `result[j]` is a place in `olds`, or -1. */
export function matchLines(olds, news) {
  const from = new Array(news.length).fill(-1);
  const taken = new Set();
  const take = (i, j) => {
    from[j] = i;
    taken.add(i);
  };
  const pairs = longestCommon(olds, news);
  for (const [i, j] of pairs) take(i, j);
  // A line that went elsewhere as it is.
  news.forEach((row, j) => {
    if (from[j] >= 0) return;
    const i = olds.findIndex((o, k) => !taken.has(k) && same(o, row));
    if (i >= 0) take(i, j);
  });
  // What was changed stands between the same neighbours.
  let [i0, j0] = [0, 0];
  for (const [i1, j1] of [...pairs, [olds.length, news.length]]) {
    const left = olds.map((_, i) => i).slice(i0, i1).filter((i) => !taken.has(i));
    const come = news.map((_, j) => j).slice(j0, j1).filter((j) => from[j] < 0);
    if (left.length === come.length) left.forEach((i, n) => take(i, come[n]));
    else {
      for (const j of come) {
        const [best] = left.filter((i) => !taken.has(i)).sort((a, b) => likeness(olds[b], news[j]) - likeness(olds[a], news[j]));
        if (best !== undefined && likeness(olds[best], news[j]) >= 0.5) take(best, j);
      }
    }
    [i0, j0] = [i1 + 1, j1 + 1];
  }
  return from;
}

/**
 * Takes in the whole text anew. A line that is still there keeps its id, also
 * with other words, another name or in another place. A name that nobody has
 * makes a figure. A figure that only the text had made goes again with its
 * last line, so a name can be corrected while it is typed.
 */
export function setText(play, text) {
  const olds = toPlain(play).filter((r) => r.kind !== "gap");
  const oldGaps = play.rows.filter((r) => r.kind === "gap");
  const kept = new Map(olds.filter((r) => r.kind === "wrong").map((r) => [writeText([readLine(r.raw)]), r]));
  // What had no speaker before does not get one from a colon in its words.
  const read = readText(text).map((r) => {
    const was = r.kind === "line" && kept.get(writeText([r]));
    return was ? { kind: "wrong", raw: was.raw, why: was.why } : r;
  });
  const news = read.filter((r) => r.kind !== "gap");
  const from = matchLines(olds, news);
  let next = play;
  let n = 0;
  const rows = read.map((r) => {
    let id;
    if (r.kind === "gap") {
      const old = oldGaps.shift();
      if (old) return old;
      [id, next] = newId(next, "g");
      return { id, kind: "gap" };
    }
    const old = olds[from[n++]];
    if (old) id = old.id;
    else [id, next] = newId(next, "l");
    const voice = old?.take && { take: old.take };
    if (r.kind === "wrong") return { id, kind: "wrong", raw: r.raw, why: old?.raw === r.raw ? old.why : r.why, ...voice };
    if (!figureNamed(next, r.name)) next = addFigure(next, { name: r.name, fromText: true });
    return { id, kind: "line", who: figureNamed(next, r.name).id, note: r.note, words: r.words, ...voice };
  });
  const speaks = new Set(rows.map((r) => r.who));
  return { ...next, rows, figures: next.figures.filter((f) => !f.fromText || speaks.has(f.id)) };
}

/** `(a pause) words` as it is typed for a figure that is already chosen. */
function noteAndWords(text) {
  const [, note = "", words] = /^\s*(?:\(([^()]*)\))?(.*)$/su.exec(text);
  return cleanWords(words) ? { note: cleanNote(note), words: cleanWords(words) } : { note: "", words: cleanWords(text) };
}

export function addLine(play, who, text) {
  const what = noteAndWords(text);
  if (!what.words) return play;
  const [id, next] = newId(withName(play, who), "l");
  return { ...next, rows: [...next.rows, { id, kind: "line", who, ...what }] };
}

/** Empty words change nothing: a line is only taken away by `removeLine`. */
export function changeLine(play, id, change) {
  const patch = { ...change };
  if (patch.words !== undefined) patch.words = cleanWords(patch.words);
  if (patch.words === "") delete patch.words;
  if (patch.note !== undefined) patch.note = cleanNote(patch.note);
  return { ...play, rows: play.rows.map((r) => (r.id === id && r.kind === "line" ? { ...r, ...patch } : r)) };
}

/** A line goes to a figure, also one that had nobody. */
export function giveLine(play, id, who) {
  return {
    ...withName(play, who),
    rows: play.rows.map((r) => {
      if (r.id !== id) return r;
      if (r.kind === "line") return { ...r, who };
      return { id, kind: "line", who, ...noteAndWords(r.raw), ...(r.take && { take: r.take }) };
    }),
  };
}

function tidy(rows) {
  const kept = rows.filter((r, i) => r.kind !== "gap" || (i > 0 && rows[i - 1].kind !== "gap"));
  return kept.at(-1)?.kind === "gap" ? kept.slice(0, -1) : kept;
}
export const removeLine = (play, id) => ({ ...play, rows: tidy(play.rows.filter((r) => r.id !== id)) });

export const startsPart = (play, id) => play.rows[play.rows.findIndex((r) => r.id === id) - 1]?.kind === "gap";
/** The first line starts a part anyway and stays as it is. */
export function setPart(play, id, starts) {
  const at = play.rows.findIndex((r) => r.id === id);
  if (at < 1 || startsPart(play, id) === starts) return play;
  if (!starts) return { ...play, rows: play.rows.toSpliced(at - 1, 1) };
  const [gap, next] = newId(play, "g");
  return { ...next, rows: play.rows.toSpliced(at, 0, { id: gap, kind: "gap" }) };
}

/** Whether a line was spoken with words that are no longer its own. */
export const isChanged = (row) => Boolean(row.take) && row.kind === "line" && row.take.fine !== row.words && !soundsAlike(row.take.words, row.words);

/** The voice is good enough for the words as they are now. */
export const keepVoice = (play, id) => ({
  ...play,
  rows: play.rows.map((r) => (r.id === id && r.take ? { ...r, take: { ...r.take, fine: r.words } } : r)),
});

export function factsOf(play) {
  const lines = play.rows.filter((r) => r.kind === "line");
  return {
    lines: lines.length,
    parts: play.rows.length ? play.rows.filter((r) => r.kind === "gap").length + 1 : 0,
    noSpeaker: play.rows.filter((r) => r.kind === "wrong").length,
    changed: lines.filter(isChanged).length,
    spoken: lines.filter((r) => r.take).length,
  };
}

const HANDED = `Narrator: Night in the castle. Everybody sleeps. Almost everybody.
Squirrel (whispers): One acorn. Only one. Nobody will miss it.
Jester: Psst! Who is there?
Squirrel: Nobody. Go back to bed.
Jester: Nobody has a very fluffy tail.
Narrator: And then the light went on.

King (yawns): Who is making that noise in my kitchen?
Jester: Nobody, my king.
King: And why is nobody holding my golden acorn?
Squirrel: It fell. Up. Into my hands.
King: That acorn has been in my family for three hundred years.
Squirrel (a pause): That explains the taste.
King: You bit into it?
Jester (aside): This is the best night of my life.

Narrator: The king looked at the acorn. The acorn did not look back.
King: It is made of wood, painted yellow. My grandfather lied to us all.
Squirrel: I can bring you a real one.
King: You would do that for me?
Squirrel: For breakfast, yes. Every day.
Jester: Then I will need a bigger table.
Narrator: And so the squirrel stayed.`;

const builtin = (id) => ({ from: "builtin", id });

/** A play as a game hands it over: every figure, the finished text. */
export function handedOver() {
  let play = { ...emptyPlay(), title: "The golden acorn" };
  play = addFigure(play, { name: "King", pic: builtin("king"), heightM: 1.8 });
  play = addFigure(play, { name: "Jester", pic: builtin("jester"), heightM: 1.6 });
  play = addFigure(play, { name: "Squirrel", pic: builtin("squirrel"), heightM: 0.4 });
  play = addFigure(play, { name: "Narrator" });
  return setText(play, HANDED);
}

/** The same play after its first two lines were spoken, one of them written
 *  anew since. */
export function spokenOnce() {
  const play = handedOver();
  const [first, second] = play.rows;
  const spoken = { ...play, rows: play.rows.map((r) => (r === first || r === second ? { ...r, take: { words: r.words } } : r)) };
  return changeLine(spoken, second.id, { words: "One acorn. Or two. Nobody will ever miss them." });
}
