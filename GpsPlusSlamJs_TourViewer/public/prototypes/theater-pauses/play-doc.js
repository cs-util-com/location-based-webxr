// A recording with all that is worked out from it once: its lanes, words,
// waves and planned pauses, and its sound with the pauses it has now.
import { createHistory } from "../theater-pins-a-timeline/history.js";
import { makeTakes, TRUTH } from "./made-take.js";
import { movedAt } from "./movement.js";
import { cutsOf, sceneLength } from "./pauses.js";
import { CAST, LINES, WHOS } from "./play-text.js";
import { renderLane } from "./sound.js";
import { FINDING, findSpeech, loudness } from "./speech.js";

/** Steps of 10 ms that are one step of a drawn wave. */
const LEVEL_STEPS = 4;

/** A recording with everything that is worked out from it once. */
export function makeDoc({ whos, takes, hears, textOf, plannedOf, movedAt: moves }) {
  const found = takes.map((take, i) =>
    findSpeech(
      take,
      FINDING,
      hears(i).map((k) => takes[k]),
    ),
  );
  const levels = takes.map((take, i) => Array.from(loudness(take), (v) => Math.min(1, v / found[i].loud)));
  const texts = found.map(({ speeches }, l) => speeches.map((speech, i) => textOf(l, speech, i)));
  const lanes = found.map(({ speeches }, i) => ({
    lengthS: takes[i].samples.length / takes[i].rate,
    speeches: speeches.map(({ from, to }) => ({ at: Math.round(1000 * from) / 1000, len: Math.round(1000 * (to - from)) / 1000, from })),
  }));
  return {
    whos: whos.map((who) => ({ who, name: CAST[who].name })),
    takes,
    leaks: found.map(({ leaks }) => leaks),
    levels,
    lanes,
    words: texts.map((row) => row.map(({ words }) => words)),
    planned: (l, i) => plannedOf(texts[l][i], texts[l][i - 1]),
    waves: found.map(({ speeches }, l) =>
      speeches.map(({ from, to }) => {
        const part = levels[l].slice(Math.round(from * 100), Math.round(to * 100));
        const steps = [];
        for (let i = 0; i < part.length; i += LEVEL_STEPS) steps.push(Math.max(...part.slice(i, i + LEVEL_STEPS)));
        return steps.length > 1 ? steps : [0, 0];
      }),
    ),
    moves,
    history: createHistory({ lanes, byHand: [] }),
    rendered: [],
    /** The gaps of each lane as sound, as they were made last. */
    gaps: lanes.map(() => new Map()),
  };
}

/** The words of a block are those that were said in its middle. */
function madeText(l, { from, to }) {
  const parts = TRUTH.filter((part) => part.who === WHOS[l] && (part.from + part.to) / 2 > from && (part.from + part.to) / 2 < to);
  return { words: parts.map(({ text }) => text).join(" "), line: parts[0]?.line };
}

/** The lanes as sound; only what has changed is made again. What was cropped
 *  is not heard in the gaps. */
export function soundOf(doc, lanes) {
  const totalS = sceneLength(lanes);
  return lanes.map((lane, i) => {
    const name = `${totalS}|${lane.speeches.map(({ at, from, len }) => [at, from, len]).join()}`;
    const last = doc.rendered[i];
    if (last?.name !== name)
      doc.rendered[i] = { name, samples: renderLane(doc.takes[i], lane, [...doc.leaks[i], ...cutsOf(lane)], totalS, doc.gaps[i]), rate: doc.takes[i].rate };
    return doc.rendered[i];
  });
}

/** The made-up play. */
export async function openMadePlay() {
  const answer = await fetch(new URL("voices.bin", import.meta.url));
  if (!answer.ok) throw new Error(`voices.bin: ${answer.status}`);
  const takes = makeTakes(new Uint8Array(await answer.arrayBuffer()));
  return makeDoc({
    whos: WHOS,
    takes: WHOS.map((who) => takes[who]),
    // What played when the later ones were recorded, whether it can be heard or not.
    hears: (i) => CAST[WHOS[i]].hears.map((who) => WHOS.indexOf(who)),
    textOf: madeText,
    plannedOf: ({ line }, before) => (line === undefined ? {} : { ...LINES[line], goesOn: before?.line === line }),
    movedAt,
  });
}
