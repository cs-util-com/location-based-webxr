// Turns made-up speech into many voices and measures each: `node sweep.js`
// prints the table that NOTES.md holds.
import { makeSpeech, vowelCurve } from "./made-speech.js";
import { largestStep, onsetNear, peak, pitchAround, resonanceShift, rms } from "./measure.js";
import { analyse, METHODS, render } from "./render.js";

export const BASES = [90, 120, 160, 200, 250];
export const PITCHES = [-8, -5, -2, 0, 4, 8, 10, 12];
export const SIZES = [-6, -4, 0, 3, 5, 7];

const spoken = new Map();
function speech(f0, fall) {
  const key = `${f0}/${fall}`;
  if (!spoken.has(key)) {
    const made = makeSpeech({ f0, fall });
    spoken.set(key, { ...made, analysis: analyse(made.samples, made.rate) });
  }
  return spoken.get(key);
}

/** The worst of everything measured on one voice at one base pitch. */
export async function measureVoice(method, f0, pitch, size) {
  const voice = { pitch, size, rough: 0, tremble: 0 };
  const factor = 2 ** (pitch / 12);
  // The film's way cannot part the two.
  const moved = method === "film" ? pitch : size;
  const falling = speech(f0, 0.12);
  const out = await render(method, falling.analysis, voice);
  const row = { pitchOff: 0, sizeOff: 0, onsetMs: 0, silence: 0 };
  for (const part of falling.parts) {
    if (part.kind === "vowel") {
      for (const at of [0.25, 0.5, 0.75]) {
        const centre = Math.round(part.from + at * (part.to - part.from));
        const wanted = part.pitchAt(centre) * factor;
        const got = pitchAround(out, falling.rate, centre, wanted);
        row.pitchOff = Math.max(row.pitchOff, Math.abs(got / wanted - 1));
      }
    } else if (part.kind === "pause") {
      const edge = Math.round(0.06 * falling.rate);
      if (part.to - part.from > 3 * edge) {
        row.silence = Math.max(row.silence, rms(out, part.from + edge, part.to - edge));
      }
    } else if (part.kind !== "gap") {
      // Not up to its end: what follows it may be louder.
      const length = Math.round((part.to - part.from) * 0.7);
      const was = onsetNear(falling.samples, falling.rate, part.from, length);
      const is = onsetNear(out, falling.rate, part.from, length);
      row.onsetMs = Math.max(row.onsetMs, (1000 * Math.abs(is - was)) / falling.rate);
    }
  }
  row.length = out.length - falling.samples.length;
  row.peak = peak(out);
  row.step = largestStep(out) / largestStep(falling.samples);
  row.finite = out.every(Number.isFinite);
  const steady = speech(f0, 0);
  const flat = await render(method, steady.analysis, voice);
  for (const part of steady.parts) {
    if (part.kind !== "vowel" || part.vowel === "i") continue;
    const centre = (part.from + part.to) >> 1;
    const got = resonanceShift(flat, steady.rate, centre, f0 * factor, vowelCurve(part.vowel, steady.rate), moved);
    row.sizeOff = Math.max(row.sizeOff, Math.abs(got - moved));
  }
  return row;
}

/** Rows over several voices as one: the largest of each number. */
export function worst(rows) {
  const all = { ...rows[0] };
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (typeof row[key] === "number") all[key] = Math.max(Math.abs(all[key]), Math.abs(row[key]));
      else all[key] &&= row[key];
    }
  }
  return all;
}

if (globalThis.process?.argv?.[1]?.endsWith("sweep.js")) {
  const line = (cells) => console.log(`| ${cells.join(" | ")} |`);
  const cells = (row) => [
    (100 * row.pitchOff).toFixed(2),
    row.sizeOff.toFixed(1),
    row.onsetMs.toFixed(1),
    row.step.toFixed(2),
    row.peak.toFixed(2),
    row.silence > 1e-6 ? `${Math.round(20 * Math.log10(row.silence))} dB` : "silent",
    row.length,
    row.finite ? "yes" : "NO",
  ];
  const HEAD = ["pitch off %", "size off, semitones", "onset off ms", "step", "peak", "pauses", "length off", "finite"];
  const only = process.argv[2]?.split(",") ?? Object.keys(METHODS);
  for (const method of only) {
    const rows = [];
    for (const f0 of BASES)
      for (const pitch of PITCHES)
        for (const size of method === "film" ? [0] : SIZES)
          rows.push({ f0, pitch, size, row: await measureVoice(method, f0, pitch, size) });
    console.log(`\n### ${METHODS[method]}\n`);
    line(["over all of", ...HEAD]);
    line(["-", ...HEAD.map(() => "-")]);
    const group = (name, key, value) =>
      line([`${name} ${value}`, ...cells(worst(rows.filter((r) => r[key] === value).map((r) => r.row)))]);
    for (const v of BASES) group("base Hz", "f0", v);
    for (const v of PITCHES) group("pitch", "pitch", v);
    if (method !== "film") for (const v of SIZES) group("size", "size", v);
    line(["everything", ...cells(worst(rows.map((r) => r.row)))]);
  }
}
