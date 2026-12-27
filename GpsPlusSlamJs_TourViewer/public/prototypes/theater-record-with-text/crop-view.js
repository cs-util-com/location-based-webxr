// The panel to crop one line at its two ends: the sound with a grip at each,
// large enough for a finger however short the block on the strip is.
import { $ } from "../theater-prompter/words.js";
import { drawWave } from "./levels.js";
import { boundsOf } from "./scene.js";

/** So much of the turn is shown around the voice, seconds. */
const AROUND_S = 0.8;
const KEY_S = 0.05;

/** @param {{ onCrop(index: number, edge: string, atS: number): void, onPlay(index: number): void,
 *   onPick(index: number): void, onDone(): void }} on */
export function createCropView(on) {
  const box = $(".crop");
  const wave = $(".wave");
  let entry = null;
  let own = [];
  let view = null;

  const draw = () => {
    const share = (s) => `${(100 * (s - view.fromS)) / (view.toS - view.fromS)}%`;
    wave.style.setProperty("--from", share(entry.fromS));
    wave.style.setProperty("--to", share(entry.toS));
    for (const grip of box.querySelectorAll(".grip")) {
      grip.setAttribute("aria-valuemin", "0");
      grip.setAttribute("aria-valuemax", (view.toS - view.fromS).toFixed(2));
      grip.setAttribute("aria-valuenow", (entry[grip.dataset.edge] - view.fromS).toFixed(2));
    }
  };

  for (const grip of box.querySelectorAll(".grip")) {
    const { edge } = grip.dataset;
    let down = null;
    grip.addEventListener("pointerdown", (e) => {
      grip.setPointerCapture(e.pointerId);
      down = { x: e.clientX, atS: entry[edge] };
    });
    grip.addEventListener("pointermove", (e) => {
      if (!down) return;
      const perPx = (view.toS - view.fromS) / wave.clientWidth;
      const atS = down.atS + (e.clientX - down.x) * perPx;
      on.onCrop(entry.index, edge, Math.max(view.fromS, Math.min(view.toS, atS)));
    });
    const lift = () => {
      if (down) on.onPlay(entry.index);
      down = null;
    };
    grip.addEventListener("pointerup", lift);
    grip.addEventListener("pointercancel", () => (down = null));
    grip.addEventListener("keydown", (e) => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (way) on.onCrop(entry.index, edge, Math.max(view.fromS, Math.min(view.toS, entry[edge] + way * KEY_S)));
    });
  }
  const goTo = (by) => () => on.onPick(own[own.findIndex((e) => e.index === entry.index) + by].index);
  $("#crop-before").addEventListener("click", goTo(-1));
  $("#crop-next").addEventListener("click", goTo(1));
  $("#crop-play").addEventListener("click", () => on.onPlay(entry.index));
  $("#crop-done").addEventListener("click", () => on.onDone());

  return {
    /** @param {{ said: object[], picked: number|null, text: string, recording: { startS, buffer }, colour: string }} o */
    render({ said, picked, text, recording, colour }) {
      const next = said.find((e) => e.index === picked) ?? null;
      box.hidden = next === null;
      const isAnother = next?.index !== entry?.index;
      entry = next;
      if (!entry) return;
      if (isAnother) {
        // Stays while a grip is pulled, or the sound would run away under it.
        const { least, most } = entry.bounds ?? boundsOf(entry);
        view = { fromS: Math.max(least, entry.fromS - AROUND_S), toS: Math.min(most, entry.toS + AROUND_S) };
        own = said.filter((e) => e.role === "own");
        const at = own.findIndex((e) => e.index === entry.index);
        $(".crop header b").textContent = `Line ${at + 1} of ${own.length}`;
        $(".crop p").textContent = text;
        $("#crop-before").disabled = at === 0;
        $("#crop-next").disabled = at === own.length - 1;
        const { startS, buffer } = recording;
        drawWave($(".wave canvas"), buffer, {
          fromS: view.fromS - startS,
          toS: view.toS - startS,
          colour,
          isMirrored: true,
        });
      }
      draw();
    },
  };
}
