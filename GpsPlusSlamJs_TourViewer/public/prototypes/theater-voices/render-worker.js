// Makes the voices away from the page, so that it never stutters. It holds one
// recording at a time; every answer carries the number of its question.
import { analyse, METHODS, render, speechSpan } from "./render.js";

let analysis = null;

const jobs = {
  load({ samples, rate }) {
    const started = performance.now();
    analysis = null;
    analysis = analyse(samples, rate);
    const ms = performance.now() - started;
    return { ms, span: speechSpan(samples, rate), voiceHz: analysis.voiceHz };
  },
  async render({ method, voice }) {
    if (!(method in METHODS) && method !== "none") throw new Error(`no method ${method}`);
    // Kept: another recording may come in while this waits.
    const mine = analysis;
    if (!mine) throw new Error("no recording");
    // Signalsmith's engine is opened first, so that its time is not counted.
    if (method === "stretch" || method === "finer") await render(method, analyse(new Float32Array(64), mine.rate), voice);
    const started = performance.now();
    const samples = await render(method, mine, voice);
    return { ms: performance.now() - started, samples };
  },
};

self.addEventListener("message", async ({ data: { id, kind, ...what } }) => {
  try {
    const answer = await jobs[kind](what);
    self.postMessage({ id, answer }, answer.samples ? [answer.samples.buffer] : []);
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
});
