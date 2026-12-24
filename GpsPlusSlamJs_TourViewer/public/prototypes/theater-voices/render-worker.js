// Makes the voices away from the page, so that it never stutters. It holds one
// recording at a time; every answer carries the number of its question.
import { analyse, METHODS, render, speechSpan } from "./render.js";

let analysis = null;

const jobs = {
  load({ samples, rate }) {
    const started = performance.now();
    analysis = analyse(samples, rate);
    const ms = performance.now() - started;
    return { ms, span: speechSpan(samples, rate), voiceHz: analysis.voiceHz };
  },
  async render({ method, voice }) {
    if (!(method in METHODS) && method !== "none") throw new Error(`no method ${method}`);
    if (!analysis) throw new Error("no recording");
    // Signalsmith's engine is opened first, so that its time is not counted.
    if (method === "stretch") await render(method, analyse(new Float32Array(64), analysis.rate), voice);
    const started = performance.now();
    const samples = await render(method, analysis, voice);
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
