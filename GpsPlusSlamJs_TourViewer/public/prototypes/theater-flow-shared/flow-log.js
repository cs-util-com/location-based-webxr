// What a person went through in a theater-flow prototype: every variant
// reports each change of state here, and a small overlay, closed at first,
// lists the steps and the distinct transitions, to be copied as text.

/** The record alone, without a page. `now` gives milliseconds. */
export function createFlowRecord({ variant, start, now = () => performance.now() }) {
  const begun = now();
  const entries = [];
  const flow = {
    state: start,
    entries,
    /**
     * The one way to report a change of state.
     * @param {string} to the state entered; the same one again is allowed
     * @param {string} event what caused it, such as "tap record"
     * @param {string} [detail] such as the character's name
     */
    go(to, event, detail = "") {
      if (!to) throw new Error("flow.go needs the state it enters");
      if (!event) throw new Error(`flow.go("${to}") needs the event that led there`);
      const at = Math.round((now() - begun) / 100) / 10;
      entries.push({ at, from: flow.state, event, to, detail });
      flow.state = to;
    },
    /** Each distinct step once, in the order first taken. */
    transitions() {
      const seen = new Map();
      for (const { from, event, to } of entries) {
        const key = JSON.stringify([from, event, to]);
        const known = seen.get(key) ?? { from, event, to, count: 0 };
        known.count += 1;
        seen.set(key, known);
      }
      return [...seen.values()];
    },
    text: () =>
      [
        `Flow ${variant}, start: ${start}`,
        ...entries.map((e) => `${e.at.toFixed(1)} s  ${e.from} --${e.event}--> ${e.to}${e.detail ? `  (${e.detail})` : ""}`),
        "Transitions:",
        ...flow.transitions().map((t) => `${t.from} --${t.event}--> ${t.to} (${t.count}x)`),
      ].join("\n"),
  };
  return flow;
}

/**
 * The record plus its overlay. The current state is on `<body data-flow>`, so
 * a stylesheet can follow it; flow.css hides the overlay's button in the
 * states `countdown` and `recording`. `window.__theaterFlow` is the record.
 */
export function createFlowLog(options) {
  const flow = createFlowRecord(options);
  const box = document.createElement("aside");
  box.className = "flow-log";
  box.innerHTML = `
    <button type="button" class="flow-log-open" aria-expanded="false" aria-label="Log of states">Log</button>
    <div class="flow-log-panel" hidden><button type="button" class="flow-log-copy">Copy</button><pre></pre></div>`;
  document.body.append(box);
  const [open, copy] = box.querySelectorAll("button");
  const panel = box.querySelector("div");
  const show = () => {
    document.body.dataset.flow = flow.state;
    box.querySelector("pre").textContent = flow.text();
  };
  open.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    open.setAttribute("aria-expanded", String(!panel.hidden));
  });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(flow.text());
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Could not copy";
    }
    setTimeout(() => (copy.textContent = "Copy"), 2000);
  });
  const { go } = flow;
  flow.go = (...step) => {
    go(...step);
    show();
  };
  show();
  window.__theaterFlow = flow;
  return flow;
}
