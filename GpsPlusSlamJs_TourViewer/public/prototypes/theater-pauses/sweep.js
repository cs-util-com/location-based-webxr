// What the three numbers and the level of `speech.js` do on the made-up play:
//   node sweep.js
// One of them is changed at a time, over quiet and loud rooms and a faint and
// a loud leak. NOTES.md says what came out.
import { readFileSync } from "node:fs";

import { makeTakes, TRUTH } from "./made-take.js";
import { GRIP_S } from "./pauses.js";
import { WHOS } from "./play-text.js";
import { FINDING, findSpeech, judge } from "./speech.js";

const bytes = readFileSync(new URL("voices.bin", import.meta.url));
const ROOMS = [0.001, 0.004, 0.012];
const LEAKS = [0, 0.05, 0.1, 0.2, 0.3];
const made = ROOMS.flatMap((noiseRms) => LEAKS.map((leak) => ({ noiseRms, leak, takes: makeTakes(bytes, { noiseRms, leak }) })));

/** Everything over all rooms and leaks that `only` lets through. */
function measure(how, only = () => true) {
  const sum = { missed: 0, extra: 0, split: 0, joined: 0, cutMs: 0, worstMs: 0 };
  for (const one of made.filter(only)) {
    for (const who of WHOS) {
      const { speeches } = findSpeech(one.takes[who], how, who === "jester" ? [one.takes.king] : []);
      const j = judge(speeches, TRUTH.filter((part) => part.who === who));
      for (const key of ["missed", "extra", "split", "joined"]) sum[key] += j[key];
      sum.cutMs += Math.round(1000 * j.cutS);
      sum.worstMs = Math.max(sum.worstMs, Math.round(1000 * j.worstCutS));
    }
  }
  return sum;
}
const row = (name, value, sum) => console.log(`${name} ${value}`.padEnd(24), Object.entries(sum).map(([k, v]) => `${k} ${v}`).join("  "));

console.log(`${made.length} recordings of ${TRUTH.length} spoken parts each`);
const LISTS = {
  quietS: [0.1, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.7, 1.2],
  roomS: [0, 0.05, 0.1, 0.15, 0.2],
  level: [0.02, 0.04, 0.06, 0.08, 0.1, 0.13, 0.16, 0.2, 0.3],
};
for (const [name, values] of Object.entries(LISTS)) {
  for (const value of values) row(name, value, measure({ ...FINDING, [name]: value }));
}
console.log("\nas set, by room noise and by leak");
for (const noiseRms of ROOMS) row("room", noiseRms, measure(FINDING, (one) => one.noiseRms === noiseRms));
for (const leak of LEAKS) row("leak", leak, measure(FINDING, (one) => one.leak === leak));

console.log(`\ngaps that get a grip, in the recording of the page (as set: over ${GRIP_S} s)`);
const page = makeTakes(bytes);
const gaps = WHOS.flatMap((who) => {
  const { speeches } = findSpeech(page[who], FINDING, who === "jester" ? [page.king] : []);
  return speeches.map(({ from }, i) => from - (speeches[i - 1]?.to ?? 0));
}).sort((a, b) => a - b);
console.log(gaps.map((g) => g.toFixed(2)).join(" "));
for (const least of [0.2, 0.3, 0.5, 0.8, 1, 1.5]) console.log(`over ${least} s: ${gaps.filter((g) => g > least).length} of ${gaps.length}`);
