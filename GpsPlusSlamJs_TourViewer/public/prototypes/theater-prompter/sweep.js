// Tries the ear's settings on made speech: `node sweep.js`. The page never
// loads this. speech-levels.json holds how loud a speech program says every
// line of the play, in three voices (slow, middle, fast), 50 values a second.
// Here somebody hesitates in the middle of the line, and the room makes noise.
import { readFileSync } from "node:fs";

import { FRAME_S, LISTEN_RATE, createEar } from "./ear.js";
import { countSounds } from "./pace.js";
import { LINES } from "./play.js";

const TRACKS = JSON.parse(readFileSync(new URL("speech-levels.json", import.meta.url), "utf8"));
/** Extra silence in the middle of a line, seconds. */
export const HESITATIONS = [0, 0.4, 0.7, 1, 1.5, 2.5];
/** How far the room's noise is below the loud parts of the voice, dB. */
export const NOISES = [45, 30, 20, 15, 10];
/** A wait longer than this counts as "never". */
const PATIENCE_S = 6;

const sum = (a, b) => 10 * Math.log10(10 ** (a / 10) + 10 ** (b / 10));

/** A repeatable stand-in for Math.random, -1 to 1. */
function dice(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

/** The quietest value in the middle third: a gap between two sounds. */
function middleGap(db) {
  let best = Math.floor(db.length / 3);
  for (let i = best; i < (2 * db.length) / 3; i++) if (db[i] < db[best]) best = i;
  return best;
}

/**
 * One line said once.
 * @returns {{ earlyS: number, waitS: number|null }} how much of the line was
 *   still to come when it was taken for over, and how long after the last
 *   word that was; null when never
 */
export function sayOnce({ db, line }, { hesitationS = 0, noise = 30, shiftDb = 0, flutter = 3, rate = LISTEN_RATE, ...options }) {
  const ear = createEar(options);
  const roll = dice(line * 7919 + Math.round(noise * 31 + hesitationS * 100));
  const loudDb = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.9)];
  const roomDb = loudDb - noise;
  const gap = middleGap(db);
  const silence = (seconds) => Array(Math.round(seconds / FRAME_S)).fill(-90);
  const said = [...db.slice(0, gap), ...silence(hesitationS), ...db.slice(gap)];
  const before = silence(3);
  const all = [...before, ...said, ...silence(PATIENCE_S)];
  const { text } = LINES[line];
  const endS = (before.length + said.length) * FRAME_S;
  for (let i = 0; i < all.length; i++) {
    if (i === Math.round(2.2 / FRAME_S)) ear.listen({ needS: countSounds(text) / rate });
    ear.hear(i * FRAME_S, sum(all[i], roomDb + flutter * roll()) + shiftDb);
    if (ear.isOver) {
      const t = i * FRAME_S;
      return { earlyS: Math.max(0, endS - t), waitS: Math.max(0, t - endS) };
    }
  }
  return { earlyS: 0, waitS: null };
}

/** Every line of every voice, with each hesitation and noise given.
 *  @returns {{ early: number, never: number, waitS: number }} parts of all,
 *   0 to 1, and the mean wait of those that ended in time */
export function sayAll({ hesitations = HESITATIONS, noises = NOISES, speakers, ...settings } = {}) {
  let [n, early, never, waits, ended] = [0, 0, 0, 0, 0];
  for (const track of TRACKS) {
    if (speakers && !speakers.includes(track.speaker)) continue;
    for (const hesitationS of hesitations) {
      for (const noise of noises) {
        const { earlyS, waitS } = sayOnce(track, { hesitationS, noise, ...settings });
        n++;
        // The last sound fades: a tenth of a second is no loss.
        if (earlyS > 0.1) early++;
        else if (waitS === null) never++;
        else {
          waits += waitS;
          ended++;
        }
      }
    }
  }
  return { early: early / n, never: never / n, waitS: ended ? waits / ended : Number.NaN };
}

const percent = (x) => `${(100 * x).toFixed(1)} %`;
const row = (name, cells) => console.log(`| ${[name, ...cells].join(" | ")} |`);

function table(title, key, values, settings = {}) {
  console.log(`\n${title}\n`);
  row(key, ["cut off too early", "never ended", "mean wait s"]);
  row("-", ["-", "-", "-"]);
  for (const value of values) {
    const { early, never, waitS } = sayAll({ ...settings, [key]: Array.isArray(settings[key]) ? [value] : value });
    row(value, [percent(early), percent(never), waitS.toFixed(2)]);
  }
}

const USUAL = { hesitations: [0, 0.4, 0.7, 1], noises: [45, 30, 20] };
const only = (key) => ({ ...USUAL, [key]: [] });
/** By name, so that several can run side by side: `node sweep.js quiet`. */
const TABLES = {
  quiet: () => table("Quiet time after a full line, s", "quietS", [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.5], USUAL),
  long: () => table("Quiet time where only just enough was said, s", "longQuietS", [0.9, 1.5, 2, 2.5, 3, 4], USUAL),
  level: () => table("Level over the room, dB", "marginDb", [4, 6, 8, 10, 12, 15, 18], { ...USUAL, noises: [45, 30, 20, 15] }),
  enough: () => table("Just enough, part of the estimate", "enough", [0.3, 0.4, 0.5, 0.6, 0.7, 0.8], USUAL),
  full: () => table("A full line, part of the estimate", "full", [0.6, 0.7, 0.8, 0.9, 1, 1.1], USUAL),
  hesitation: () => table("Hesitation in the middle, s", "hesitations", HESITATIONS, only("hesitations")),
  noise: () => table("Noise below the voice, dB", "noises", NOISES, only("noises")),
  flutter: () => table("The noise goes up and down by, dB", "flutter", [0, 3, 6, 9], USUAL),
  rate: () => table("Rate that the estimate takes, groups of vowels a second", "rate", [3, 3.5, 4, 5, 6], USUAL),
  softer: () => table("Voice and room together softer by, dB", "shiftDb", [0, -10, -20, -30], USUAL),
  speakers: () => {
    for (const speaker of ["slow", "middle", "fast"]) {
      table(`Quiet time, ${speaker} voice`, "quietS", [0.6, 0.9, 1.2], { ...USUAL, speakers: [speaker] });
    }
  },
};

if (process.argv[1]?.endsWith("sweep.js")) {
  const names = process.argv.slice(2);
  for (const name of names.length > 0 ? names : Object.keys(TABLES)) TABLES[name]();
}
