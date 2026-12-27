// The measurement of cutting in for NOTES.md: `node sweep.js`. A spoken line
// that begins while the other voice still comes back from the speaker; how far
// from its true ends it is found. The page never loads this.
import { readFileSync } from "node:fs";

import { FRAME_S } from "../theater-prompter/ear.js";
import { voiceSpan } from "../theater-record-with-text/voice-span.js";

const SPOKEN = JSON.parse(readFileSync(new URL("../theater-prompter/speech-levels.json", import.meta.url), "utf8"));
const LOUD_DB = -45;
const WAIT_S = 0.4;
const sum = (...values) => 10 * Math.log10(values.reduce((all, db) => all + 10 ** (db / 10), 0));

function measure(name, { echoDb = -45, limitDb = -35, ownDb = 0 } = {}) {
  let n = 0;
  const bad = { none: 0, early: 0, late: 0, cut: 0 };
  SPOKEN.forEach(({ db }, i) => {
    const own = db.slice(
      db.findIndex((v) => v > LOUD_DB),
      db.findLastIndex((v) => v > LOUD_DB) + 1,
    );
    const voice = SPOKEN[(i + 7) % SPOKEN.length].db;
    const peak = Math.max(...voice);
    for (const belowS of [0.5, 1, 2, 4]) {
      const from = Math.round(WAIT_S / FRAME_S);
      const below = Math.round(belowS / FRAME_S);
      const frames = Array.from({ length: from + own.length + 40 }, (_, k) => {
        const echo = k < below ? voice[(k + 20) % voice.length] - peak + echoDb : -90;
        const mine = own[k - from] === undefined ? -90 : own[k - from] + ownDb;
        const heard = sum(-60, echo, mine);
        return { t: (k + 1) * FRAME_S, db: k < below && heard <= limitDb ? -Infinity : heard };
      });
      const span = voiceSpan(frames, { beganS: 0, tapS: frames.length * FRAME_S, roomDb: -61.5, isAfterVoice: true });
      n += 1;
      if (!span) bad.none += 1;
      else {
        if (span.fromS < WAIT_S - 0.25) bad.early += 1;
        if (span.fromS > WAIT_S + 0.05) bad.late += 1;
        if (span.toS < WAIT_S + own.length * FRAME_S - 0.05) bad.cut += 1;
      }
    }
  });
  const part = (v) => `${((100 * v) / n).toFixed(1)} %`.padStart(8);
  console.log(name.padEnd(34), String(n).padStart(4), ...Object.values(bad).map(part));
}

console.log("".padEnd(34), "cases", "   none", "   early", "    late", " end cut");
measure("chosen: limit -35, echo -45");
for (const echoDb of [-60, -40, -35, -30, -25, -20]) measure(`echo at ${echoDb} dB`, { echoDb });
for (const limitDb of [-Infinity, -45, -30, -25, -20]) measure(`limit ${limitDb} dB`, { limitDb });
for (const ownDb of [-6, -12, -18]) measure(`own voice ${ownDb} dB`, { ownDb });
