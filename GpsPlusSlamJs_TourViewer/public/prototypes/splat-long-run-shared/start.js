// Puts a variant on the page: the view, the run, the clock and the menu of the
// prototype. A variant brings `draw(state, run)` and, if it wants, `onTap`,
// `inset` (what of the picture its panel takes) and `glow`.
import { createRun, JUMPS, sharpOf } from "./run.js";
import { createScene } from "./scene.js";

function buildMenu(run, setNight, night) {
  const menu = document.createElement("details");
  menu.className = "proto";
  menu.innerHTML = `<summary>Prototype</summary><div>
    <p>Jump to</p>
    ${JUMPS.map(([name, label]) => `<button type="button" data-jump="${name}">${label}</button>`).join("")}
    <p>The scene</p>
    <button type="button" data-night></button>
    <a href="../splat-long-run/index.html">All variants</a></div>`;
  const light = menu.querySelector("[data-night]");
  const show = () => (light.textContent = night ? "Make it day" : "Make it evening");
  show();
  menu.addEventListener("click", (e) => {
    const jump = e.target.closest("[data-jump]");
    if (jump) run.jump(jump.dataset.jump);
    if (e.target === light) {
      night = !night;
      setNight(night);
      show();
    }
    if (jump || e.target === light) menu.open = false;
  });
  document.addEventListener("pointerdown", (e) => {
    if (!menu.contains(e.target)) menu.open = false;
  });
  document.body.append(menu);
}

export function start({ draw, onTap = () => {}, inset = () => [0, 0], glow = () => 0 }) {
  const run = createRun();
  const host = document.querySelector("#view");
  const scene = createScene(host, { onTurn: run.turn, onTap: () => onTap(run.state, run) });
  const asked = new URLSearchParams(location.search);
  const night = asked.get("scene") === "evening";
  if (night) scene.setNight(true);
  if (JUMPS.some(([name]) => name === asked.get("at"))) run.jump(asked.get("at"));
  buildMenu(run, scene.setNight, night);
  let was = performance.now();
  const frame = (now) => {
    // A page in the background gets no frames, so its time stands still too.
    run.tick(Math.min(1, Math.max(0, now - was) / 1000));
    was = now;
    const s = run.state;
    draw(s, run);
    scene.setInset(...inset(s));
    scene.showPhoto(s.phase === "lining");
    scene.draw(sharpOf(s), glow(s), now);
    document.body.dataset.drawn = "yes";
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Changes a text or an attribute only when it differs: the page is drawn
 *  every frame, and a screen reader should hear each sentence once. */
export function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
export function setHtml(el, html) {
  if (el.dataset.html === html) return;
  el.dataset.html = html;
  el.innerHTML = html;
}
