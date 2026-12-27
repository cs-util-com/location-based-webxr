// Finds where somebody speaks in a take, from its loudness alone, and does
// not take a voice that came out of the loudspeaker for the person's own.

/** `quietS` of quiet ends a speech, `roomS` of room stays around it, and
 *  `level` is how loud a voice is at least, a part of its loud moments. */
export const FINDING = Object.freeze({ quietS: 0.3, roomS: 0.1, level: 0.1 });

const STEP_S = 0.01;
/** The voice's loud moments: this part of all is quieter, and still true for a
 *  take in which there is little speech. */
const LOUD_PART = 0.98;
const QUIET_PART = 0.2;
/** A voice stands out this many times over the room. */
const OVER_ROOM = 3;
/** Shorter than this is a click, not a word. */
const CLICK_S = 0.05;
/** A voice from the loudspeaker arrives up to this late, and a little early
 *  when the two clocks are not quite together. */
const LATE_S = 0.2;
const EARLY_S = 0.05;
/** It is never heard louder than this part of itself, and one's own voice is
 *  this many times louder than it. */
const MOST_LEAK = 0.35;
const OVER_LEAK = 2;
/** In this part of the stretches with another voice one is silent oneself. */
const LEAK_PART = 0.3;
const STRETCH_S = 0.5;

const partOf = (values, part) => [...values].sort((a, b) => a - b)[Math.floor(part * (values.length - 1))] ?? 0;

/** Loudness in steps of 10 ms, each with its neighbours. */
export function loudness({ samples, rate }) {
  const size = Math.round(STEP_S * rate);
  const power = new Float32Array(Math.ceil(samples.length / size));
  for (let n = 0; n < samples.length; n++) power[Math.floor(n / size)] += samples[n] ** 2 / size;
  return power.map((p, i) => Math.sqrt((p + (power[i - 1] ?? p) + (power[i + 1] ?? p)) / 3));
}

/** For each step the loudest other voice that can be heard in it. */
function heardFrom(others, length) {
  const heard = new Float32Array(length);
  const late = Math.round(LATE_S / STEP_S);
  const early = Math.round(EARLY_S / STEP_S);
  for (const other of others) {
    const loud = loudness(other);
    for (let i = 0; i < length; i++) {
      let most = 0;
      for (let k = Math.max(0, i - late); k <= Math.min(loud.length - 1, i + early); k++) most = Math.max(most, loud[k]);
      heard[i] = Math.hypot(heard[i], most);
    }
  }
  return heard;
}

/** Which part of the other voices gets into the take: the loudest moment of
 *  each half second against theirs. Where one speaks oneself it is far more. */
function leakOf(steps, heard) {
  const audible = 0.3 * heard.reduce((most, v) => Math.max(most, v), 0);
  const size = STRETCH_S / STEP_S;
  const parts = [];
  for (let from = 0; from < steps.length; from += size) {
    const other = Math.max(...heard.subarray(from, from + size));
    if (other > 0 && other > audible) parts.push(Math.max(...steps.subarray(from, from + size)) / other);
  }
  return Math.min(MOST_LEAK, partOf(parts, LEAK_PART));
}

/**
 * @param {{ samples: Float32Array, rate: number }} take
 * @param {{ quietS: number, roomS: number, level: number }} how
 * @param {{ samples, rate }[]} others the takes that played while this one
 *   was made, from its first second on
 * @returns {{ speeches: { from: number, to: number }[],
 *   leaks: { from: number, to: number }[], loud: number }} seconds; `leaks` is
 *   where another voice is heard, `loud` how loud the loud moments are
 */
export function findSpeech(take, how = FINDING, others = []) {
  const { quietS, roomS, level } = how;
  const steps = loudness(take);
  const loud = partOf(steps, LOUD_PART);
  const least = Math.max(level * loud, OVER_ROOM * partOf(steps, QUIET_PART), 1e-4);
  const heard = heardFrom(others, steps.length);
  const leak = leakOf(steps, heard);
  const own = steps.map((v, i) => (v > Math.max(least, OVER_LEAK * leak * heard[i]) ? 1 : 0));

  const lengthS = take.samples.length / take.rate;
  const found = [];
  let last = null;
  own.forEach((is, i) => {
    if (!is) return;
    if (last && (i - last.to) * STEP_S < quietS) Object.assign(last, { to: i + 1, steps: last.steps + 1 });
    else found.push((last = { from: i, to: i + 1, steps: 1 }));
  });
  const words = found.filter((f) => f.steps * STEP_S >= CLICK_S);
  const speeches = words.map((f, i) => {
    // Two that are nearer than their rooms share what is between them.
    const before = words[i - 1] ? (words[i - 1].to + f.from) / 2 : 0;
    const after = words[i + 1] ? (words[i + 1].from + f.to) / 2 : lengthS / STEP_S;
    return {
      from: Math.max(before, f.from - roomS / STEP_S) * STEP_S,
      to: Math.min(after, f.to + roomS / STEP_S) * STEP_S,
    };
  });

  const floor = partOf(steps, QUIET_PART);
  const leaks = [];
  heard.forEach((h, i) => {
    if (leak * h < 0.5 * floor) return;
    const at = leaks.at(-1);
    if (at && i * STEP_S - at.to < 0.05) at.to = (i + 1) * STEP_S;
    else leaks.push({ from: i * STEP_S, to: (i + 1) * STEP_S });
  });
  return { speeches, leaks, loud };
}

/**
 * How well `speeches` fit what was really said: `truth` is the spoken parts of
 * one figure, `{ from, to, line }`, a line being one or more of them.
 * @returns {{ missed, extra, split, joined, cutS: number, worstCutS: number }}
 *   `split`: breaks inside a line, `joined`: two lines in one block, `cutS`:
 *   speech outside of every block
 */
export function judge(speeches, truth) {
  const shared = (a, b) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));
  const lost = truth.map((part) => Math.max(0, part.to - part.from - speeches.reduce((sum, s) => sum + shared(s, part), 0)));
  const linesIn = speeches.map((s) => new Set(truth.filter((part) => shared(s, part) > 0).map(({ line }) => line)));
  const sum = (values) => values.reduce((all, v) => all + v, 0);
  const lines = [...new Set(truth.map(({ line }) => line))];
  return {
    missed: truth.filter((part, i) => lost[i] > 0.9 * (part.to - part.from)).length,
    extra: linesIn.filter((on) => on.size === 0).length,
    split: sum(lines.map((line) => Math.max(0, linesIn.filter((on) => on.has(line)).length - 1))),
    joined: sum(linesIn.map((on) => Math.max(0, on.size - 1))),
    cutS: sum(lost),
    worstCutS: Math.max(0, ...lost),
  };
}
