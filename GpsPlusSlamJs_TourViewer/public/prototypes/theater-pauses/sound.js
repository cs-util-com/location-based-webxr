// The sound of one lane as it is played: every speech as it was recorded, and
// between them the take's own quiet, longer or shorter. Where nothing was
// recorded for a moment, other quiet of the same take is faded in.
import { noise } from "../theater-voices/made-speech.js";
import { gapAt, sceneLength } from "./pauses.js";

/** One quiet goes over into the other within this, seconds. */
const FADE_S = 0.04;
/** Pieces of the room are this long, and at least that long. */
const PIECE_S = 0.7;
const LEAST_S = 0.12;

/** Where a take is quiet: no speech and no other voice. */
export function quietParts(lane, leaks) {
  const parts = [];
  const taken = [...lane.speeches.map(({ from, len }) => ({ from, to: from + len })), ...leaks].sort((a, b) => a.from - b.from);
  let t = 0;
  for (const { from, to } of [...taken, { from: lane.lengthS, to: lane.lengthS }]) {
    if (from - t >= LEAST_S) parts.push({ from: t, to: from });
    t = Math.max(t, to);
  }
  return parts;
}

/** `length` samples of room, laid together from pieces of `parts` that go
 *  over into each other. Without any quiet part there is only silence. */
function roomTone({ samples, rate }, parts, length, seed) {
  const out = new Float32Array(length);
  if (!parts.length) return out;
  const roll = noise(seed);
  const pick = (n) => Math.min(n - 1, Math.floor(((roll() + 1) / 2) * n));
  // The longest parts only: a short one would be heard to repeat.
  const best = [...parts].sort((a, b) => b.to - b.from - a.to + a.from).slice(0, 4);
  const fade = Math.round(FADE_S * rate);
  for (let at = -fade; at < length; ) {
    const { from, to } = best[pick(best.length)];
    const first = Math.ceil(from * rate);
    const has = Math.min(Math.floor(to * rate), samples.length) - first;
    const size = Math.min(has, Math.round(PIECE_S * rate));
    const start = first + pick(has - size + 1);
    for (let n = Math.max(0, -at); n < size && at + n < length; n++) {
      const edge = Math.min(1, (n + 0.5) / fade, (size - n - 0.5) / fade);
      out[at + n] += samples[start + n] * Math.sin((Math.PI / 2) * edge);
    }
    at += size - fade;
  }
  return out;
}

/**
 * @param {{ samples: Float32Array, rate: number }} take
 * @param {object} lane as in `pauses.js`
 * @param {{ from: number, to: number }[]} leaks where another voice is heard in
 *   the take: it would sound at the wrong moment, so room takes its place
 * @param {number} totalS
 * @param {Map<string, Float32Array>} kept the gaps that were made before, for
 *   the same take: only one that has changed is made again. The gaps of this
 *   call take their place.
 * @returns {Float32Array} from the scene's first second on
 */
export function renderLane(take, lane, leaks = [], totalS = sceneLength([lane]), kept = new Map()) {
  const { samples, rate } = take;
  const at = (s) => Math.round(s * rate);
  const out = new Float32Array(at(totalS));
  const parts = quietParts(lane, leaks);
  const isLeak = new Uint8Array(samples.length);
  for (const { from, to } of leaks) isLeak.fill(1, Math.max(0, at(from)), Math.max(0, at(to)));

  for (const { at: t, from, len } of lane.speeches) {
    const start = at(from);
    out.set(samples.subarray(start, Math.min(samples.length, start + at(t + len) - at(t), start + out.length - at(t))), at(t));
  }
  const before = new Map(kept);
  kept.clear();
  // The room comes from all quiet parts, and those from what is no voice.
  const quiet = parts.map(({ from, to }) => `${from}-${to}`).join();
  for (let i = 0; i <= lane.speeches.length; i++) {
    const gap = gapAt(lane, i);
    const isEnd = i === lane.speeches.length;
    const a = at(gap.at);
    const b = isEnd ? out.length : at(gap.to);
    const from = at(gap.from);
    const till = isEnd ? samples.length : at(gap.till);
    const length = b - a;
    if (length <= 0) continue;
    const name = [i, from, till, length, quiet].join();
    const last = before.get(name);
    if (last) {
      kept.set(name, last);
      out.set(last, a);
      continue;
    }
    // Its own sound from both ends, as far as it reaches; all of it when
    // the gap is as it was.
    const isSame = !isEnd && Math.abs(length - (till - from)) <= 1;
    const reach = isSame ? length : Math.min(till - from, length) / (isEnd ? 1 : 2);
    const fade = Math.max(1, Math.min(at(FADE_S), Math.floor(length / 4)));
    const room = roomTone(take, parts, length, 11 + i);
    let own = 1;
    for (let n = 0; n < length; n++) {
      const isHead = isSame || isEnd || n < length / 2;
      const left = isSame ? Infinity : reach - (isHead ? n : length - n);
      const source = isHead ? from + n : till - (length - n);
      // Looks ahead, so that the fade is over where the other voice begins.
      const isLeaked = isLeak[source] || isLeak[source + fade];
      // Next to a speech the gap is what was recorded there, leak or not:
      // the speech itself holds it too, and a change there would be a click.
      const isEdge = !isEnd && length - n <= fade;
      const isFree = isEdge || (left > fade && !isLeaked && source < samples.length);
      own = Math.min(1, Math.max(0, own + (isFree ? 1 : -1) / fade));
      out[a + n] = (samples[source] ?? 0) * Math.sin((Math.PI / 2) * own) + room[n] * Math.cos((Math.PI / 2) * own);
    }
    kept.set(name, out.slice(a, b));
  }
  return out;
}

/** The largest step between two samples next to each other. */
export function largestStep(samples, from = 0, to = samples.length) {
  let most = 0;
  for (let n = Math.max(1, Math.round(from)); n < Math.min(to, samples.length); n++) most = Math.max(most, Math.abs(samples[n] - samples[n - 1]));
  return most;
}
