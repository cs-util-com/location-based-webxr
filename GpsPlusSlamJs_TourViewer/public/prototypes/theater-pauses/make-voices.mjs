// Speaks the play once with Flite (its own voices) and keeps the words as
// `voices.bin` with their lengths in `voices.js`. Needs `flite` and `ffmpeg`:
//   node make-voices.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { encode } from "./adpcm.js";
import { LINES } from "./play-text.js";

const RATE = 16000;
/** Whose voice; `up` is how much higher it is made, `slow` how much slower. */
const VOICES = {
  king: { voice: "rms", up: 0.9, slow: 0.92 },
  jester: { voice: "awb", up: 1.16, slow: 1.12 },
  squirrel: { voice: "slt", up: 1.42, slow: 1.4 },
};
const PEAK = 0.7;
/** A word begins and ends where 5 ms are this loud, a part of its peak. */
const EDGE = 0.012;

const here = (name) => new URL(name, import.meta.url);
const folder = mkdtempSync(join(tmpdir(), "voices-"));

function speak(who, text) {
  const { voice, up, slow } = VOICES[who];
  const wav = join(folder, "said.wav");
  execFileSync("flite", ["-voice", voice, "--setf", `duration_stretch=${slow}`, "-t", text, "-o", wav]);
  const filter = `asetrate=${Math.round(RATE * up)},aresample=${RATE},highpass=f=70`;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", wav, "-af", filter, "-f", "f32le", "-ac", "1", "-"]);
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const peak = all.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  const step = RATE / 200;
  const loud = [];
  for (let n = 0; n + step <= all.length; n += step) {
    loud.push(Math.hypot(...all.subarray(n, n + step)) / Math.sqrt(step) > EDGE * peak);
  }
  const said = all.slice(loud.indexOf(true) * step, (loud.lastIndexOf(true) + 1) * step);
  const ramp = 0.004 * RATE;
  return said.map((v, n) => ((PEAK * v) / peak) * Math.min(1, n / ramp, (said.length - 1 - n) / ramp));
}

const parts = [];
const all = [];
for (const { who, parts: texts } of LINES) {
  for (const text of texts) {
    if (typeof text !== "string") continue;
    const said = speak(who, text);
    parts.push(said.length);
    for (const v of said) all.push(v);
  }
}
rmSync(folder, { recursive: true });
writeFileSync(here("voices.bin"), encode(Float32Array.from(all)));
writeFileSync(
  here("voices.js"),
  `// Made by make-voices.mjs: how long each spoken part in voices.bin is, samples.
export const RATE = ${RATE};
export const PARTS = Object.freeze(${JSON.stringify(parts).replaceAll(",", ", ")});\n`,
);
console.log(parts.map((n) => (n / RATE).toFixed(2)).join(" "), "s, together", (all.length / RATE).toFixed(1));
