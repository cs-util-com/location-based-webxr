/** The prototype's own panel and address; nothing here belongs to the design. */
import { buildDemoPackage, packageFile } from "../splat-viewer-shared/splat-demo-package.mjs";

export function readAddress() {
  const q = new URLSearchParams(location.search);
  const theme = q.get("theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  const pixels = Number(q.get("pixels"));
  return {
    state: q.get("state") ?? "start",
    hold: q.get("hold") === "firm" ? "firm" : "soft",
    path: q.get("path") !== "off",
    density: Math.min(3, Math.max(0.1, Number(q.get("density")) || 1)),
    quiet: q.get("sway") === "off",
    pixels: pixels > 0 ? pixels : null,
  };
}

/** A real file for each refusal, so that the real reader refuses it. */
export function demoFile(kind) {
  if (kind === "not-a-package") return new Blob(["a holiday letter, not a walk"]);
  const pkg = buildDemoPackage({ density: 0.02 });
  if (kind === "practice") pkg.manifest.placeholder = true;
  if (kind === "newer") pkg.manifest.version = 2;
  if (kind === "empty") {
    for (const s of pkg.stretches) {
      s.ply = null;
      s.info.splat = null;
    }
  }
  if (kind === "damaged") pkg.stretches.forEach((s) => (s.ply = s.ply.slice(0, 2000)));
  return packageFile(pkg);
}

export function buildPanel(root, { options, states, hold, onState, onHold }) {
  const go = (changes) => {
    const q = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    location.search = q.toString();
  };
  const groups = [
    ["How strongly the view is held near the walk", [["soft", "Softly"], ["firm", "Firmly"]], (v) => hold() === v, (v) => {
      onHold(v);
      keep("hold", v);
    }],
    ["Go to a state", states.map((s) => [s, s]), () => false, (v) => {
      onState(v);
      keep("state", v);
    }],
    ["The walked line (older files lack it)", [["on", "Known"], ["off", "Guessed"]], (v) => (options.path ? "on" : "off") === v, (v) => go({ path: v })],
    ["Detail of the drawn example", [["1", "1x"], ["2", "2x"], ["3", "3x"]], (v) => String(options.density) === v, (v) => go({ density: v })],
    ["Colours", [["", "System"], ["dark", "Dark"], ["light", "Light"]], (v) => (document.documentElement.dataset.theme ?? "") === v, (v) => go({ theme: v || null })],
  ];
  const keep = (k, v) => {
    const q = new URLSearchParams(location.search);
    q.set(k, v);
    history.replaceState(null, "", `?${q}`);
  };
  const marks = [];
  for (const [title, choices, isOn, act] of groups) {
    const h = document.createElement("h3");
    h.textContent = title;
    const row = document.createElement("div");
    row.className = "choices";
    for (const [value, label] of choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", () => act(value));
      marks.push(() => b.setAttribute("aria-pressed", String(isOn(value))));
      row.append(b);
    }
    root.append(h, row);
  }
  return { render: () => marks.forEach((m) => m()) };
}
