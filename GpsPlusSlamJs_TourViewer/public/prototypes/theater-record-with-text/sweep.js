// The measurements in NOTES.md: `node sweep.js`. Spoken lines with a wait
// before, a wait behind and the sound of a finger on the glass; how far from
// the true ends the voice is found. The page never loads this.
import { readFileSync } from "node:fs";

import { FRAME_S } from "../theater-prompter/ear.js";
import { voiceSpan } from "./voice-span.js";

const SPOKEN = JSON.parse(readFileSync(new URL("../theater-prompter/speech-levels.json", import.meta.url), "utf8"));
const LOUD_DB = -45;

/** One turn: `restS` between the last sound and the finger, which the page
 *  hears of `lateS` after it was heard. */
function turnOf({ db }, { restS, noiseDb, lateS, thumpDb }) {
  const from = db.findIndex((v) => v > LOUD_DB);
  const to = db.findLastIndex((v) => v > LOUD_DB) + 1;
  const quiet = (s) => Array.from({ length: Math.round(s / FRAME_S) }, () => -90);
  const all = [
    ...quiet(2),
    ...db.slice(from, to),
    ...quiet(restS),
    ...Array.from({ length: 5 }, (_, i) => thumpDb - 4 * i),
    ...quiet(0.3),
  ];
  const frames = all.map((v, i) => ({
    t: (i + 1) * FRAME_S,
    db: 10 * Math.log10(10 ** (v / 10) + 10 ** ((noiseDb + 2 * Math.sin(i * 2.3)) / 10)),
  }));
  const firstS = Math.round(2 / FRAME_S) * FRAME_S;
  const lastS = firstS + (to - from) * FRAME_S;
  const thumpS = lastS + Math.round(restS / FRAME_S) * FRAME_S;
  return { frames, firstS, lastS, thumpS, turn: { beganS: 0, tapS: thumpS + lateS, roomDb: noiseDb - 1.5 } };
}

function measure(name, more = {}, options = {}) {
  let n = 0;
  const bad = { none: 0, start: 0, end: 0, tap: 0 };
  for (const spoken of SPOKEN) {
    for (const restS of more.restS ?? [0.1, 0.3, 0.6, 2]) {
      for (const noiseDb of more.noiseDb ?? [-65, -55]) {
        for (const lateS of more.lateS ?? [0.02, 0.06, 0.1]) {
          for (const thumpDb of [-30, -12]) {
            const { frames, firstS, lastS, thumpS, turn } = turnOf(spoken, { restS, noiseDb, lateS, thumpDb });
            const span = voiceSpan(frames, turn, options);
            n += 1;
            if (!span) bad.none += 1;
            else {
              if (span.fromS > firstS + 0.05) bad.start += 1;
              if (span.toS < lastS - 0.05) bad.end += 1;
              if (span.toS > thumpS + 0.001) bad.tap += 1;
            }
          }
        }
      }
    }
  }
  const part = (v) => `${((100 * v) / n).toFixed(1)} %`.padStart(8);
  console.log(name.padEnd(30), String(n).padStart(5), ...Object.values(bad).map(part));
}

console.log("".padEnd(30), "cases", "    none", "   start", "     end", "  tap in");
measure("chosen");
for (const marginDb of [4, 6, 12, 18]) measure(`margin ${marginDb} dB`, {}, { marginDb });
for (const tapS of [0.1, 0.15, 0.3, 0.5]) measure(`finger up to ${tapS} s before`, {}, { tapS });
for (const restS of [0, 0.04, 0.1, 0.2, 0.5]) measure(`tap ${restS} s after the word`, { restS: [restS] });
for (const lateS of [-0.06, 0, 0.1, 0.15, 0.2, 0.3]) measure(`page hears tap ${lateS} s late`, { lateS: [lateS] });
for (const noiseDb of [-50, -45, -40, -35]) measure(`room at ${noiseDb} dB`, { noiseDb: [noiseDb] });
