// Two short takes of the person's own, one after the other: the first is
// heard while the second is made. They are held in memory only.
import { LONGEST_S, record } from "../theater-voices/mic.js";
import { findSpeech } from "./speech.js";




const $ = (id) => document.getElementById(id);
const TURNS = [
  { title: "First you are the King", text: "Say two or three short sentences, and leave gaps for the Jester to answer. Up to 20 seconds.", go: "Record the King" },
  { title: "Now you are the Jester", text: "You hear the King while you answer him. With headphones the two voices stay apart better.", go: "Record the Jester" },
];

/** Without its first `s` seconds. */
const later = ({ samples, rate }, s) => ({ samples: samples.slice(Math.max(0, Math.round(s * rate))), rate });

function reasonOf(error) {
  if (error?.name === "NotAllowedError") return "The page may not use the microphone. Allow it in the browser's settings for this page, then try again.";
  if (error?.name === "NotFoundError") return "No microphone was found.";
  return "The recording did not work. Try again.";
}

/**
 * @param {ReturnType<import("./player.js").createPlayer>} player
 * @param {(takes: { samples: Float32Array, rate: number }[]) => void} onTakes
 */
export function createOwnVoice(player, onTakes) {
  const dialog = $("recorder");
  const go = $("recorder-go");
  let takes = [];
  let running = null;
  let isBusy = false;
  let visit = 0;

  function render(trouble = "") {
    const { title, text, go: label } = TURNS[takes.length] ?? TURNS[1];
    $("recorder-title").textContent = running ? "Speak now" : title;
    $("recorder-text").textContent = text;
    $("recorder-trouble").textContent = trouble;
    $("recorder-trouble").hidden = !trouble;
    $("meter").hidden = !running;
    go.disabled = isBusy;
    go.classList.toggle("records", Boolean(running));
    go.textContent = isBusy ? "One moment…" : running ? "Stop" : label;
  }

  async function start() {
    isBusy = true;
    render();
    const mine = visit;
    const context = player.open();
    const began = await record(context, () => void stop());
    if (mine !== visit) {
      await began.stop();
      return;
    }
    let lateS = 0;
    if (takes.length === 1) {
      const [king] = takes;
      const at = player.play([king], 0, king.samples.length / king.rate);
      // The Jester's second 0 is when the King's is heard.
      lateS = began.seconds + at - context.currentTime + (context.outputLatency || 0);
    }
    running = { ...began, lateS, get seconds() { return began.seconds; } };
    isBusy = false;
    render();
    watch(running);
  }

  function watch(one) {
    if (running !== one) return;
    const s = one.seconds;
    $("meter").style.setProperty("--level", one.level().toFixed(2));
    go.textContent = `Stop (${Math.floor(s)} s)`;
    if (s >= LONGEST_S - 0.2) void stop();
    else requestAnimationFrame(() => watch(one));
  }

  async function stop() {
    if (!running) return;
    const one = running;
    const mine = visit;
    running = null;
    isBusy = true;
    render();
    player.stop();
    let trouble = "";
    try {
      const take = later(await one.stop(), one.lateS);
      if (mine !== visit) return;
      const others = takes.slice(0, 1);
      if (findSpeech(take, undefined, others).speeches.length === 0) trouble = "No voice was heard. Hold the phone nearer and try again.";
      else takes = [...takes, take];
    } catch (error) {
      if (mine !== visit) return;
      trouble = reasonOf(error);
    }
    isBusy = false;
    if (takes.length === 2) {
      dialog.close();
      onTakes(takes);
    } else render(trouble);
  }

  go.addEventListener("click", () => {
    if (running) return void stop();
    const mine = visit;
    start().catch((error) => {
      if (mine !== visit) return;
      isBusy = false;
      running = null;
      render(reasonOf(error));
    });
  });
  $("recorder-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    visit += 1;
    const one = running;
    running = null;
    isBusy = false;
    if (one) {
      player.stop();
      void one.stop().catch(() => {});
    }
  });
  return {
    /** The page is out of sight: what was said until now is kept. */
    hide: () => void stop(),
    open() {
      takes = [];
      isBusy = false;
      render();
      dialog.showModal();
    },
  };
}
