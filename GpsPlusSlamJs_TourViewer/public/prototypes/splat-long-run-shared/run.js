// The made-up run: about 90 seconds here stand for about 25 minutes. Nothing
// is computed. The variants read `state` and call the actions.

export const LINING = 18; // seconds of the prototype
export const WHOLE = 90;
const SECONDS_PER_MINUTE = 3.6;

export const JUMPS = [
  ["lining", "Lining up"],
  ["started", "Just started"],
  ["half", "Half way"],
  ["paused", "Paused"],
  ["finished", "Finished by itself"],
  ["returned", "Page came back"],
  ["failed", "Failed"],
];
const PLACES = {
  lining: { phase: "lining", t: 1 },
  started: { phase: "sharpening", t: LINING },
  half: { phase: "sharpening", t: 52 },
  paused: { phase: "paused", t: 60 },
  finished: { phase: "over", t: WHOLE, end: "itself" },
  returned: { phase: "returned", t: 47 },
  failed: { phase: "over", t: 56, end: "failed" },
};

export function createRun() {
  // phase: lining, sharpening, paused, returned, over
  // end: itself, enough, failed; save and out: no, busy, done
  const state = { phase: "lining", t: 0, end: null, save: "no", out: "no", turning: false, since: 0 };
  let timer = 0;
  const go = (phase, more = {}) => Object.assign(state, { phase, since: 0 }, more);
  const work = (what) => {
    if (state.phase !== "over" || state[what] !== "no") return;
    state[what] = "busy";
    state.since = 0;
    timer = setTimeout(() => {
      state[what] = "done";
      state.since = 0;
    }, 1300);
  };
  return {
    state,
    tick(seconds) {
      state.since += seconds;
      if (state.turning || (state.phase !== "lining" && state.phase !== "sharpening")) return;
      state.t = Math.min(WHOLE, state.t + seconds);
      if (state.phase === "lining" && state.t >= LINING) go("sharpening");
      if (state.t >= WHOLE) go("over", { end: "itself" });
    },
    turn(yes) {
      state.turning = yes;
    },
    pause() {
      if (state.phase === "sharpening") go("paused");
    },
    goOn() {
      if (state.phase === "paused" || state.phase === "returned") go("sharpening");
    },
    enough() {
      if (state.phase === "paused" || state.phase === "returned") go("over", { end: "enough" });
    },
    save: () => work("save"),
    exportSplat() {
      if (state.save === "done") work("out");
    },
    jump(name) {
      clearTimeout(timer);
      go("lining", { end: null, save: "no", out: "no", turning: false, ...PLACES[name] });
    },
  };
}

export const doneOf = (s) => s.t / WHOLE;
export const sharpOf = (s) => Math.max(0, (s.t - LINING) / (WHOLE - LINING));
export const minutesOf = (from, until) => Math.max(1, Math.ceil((until - from) / SECONDS_PER_MINUTE - 0.01));
const minutes = (n) => (n < 2 ? "about a minute" : `about ${String(n)} minutes`);
const upper = (text) => text[0].toUpperCase() + text.slice(1);
export const leftOf = (s) => `${upper(minutes(minutesOf(s.t, WHOLE)))} left`;
export const firstLookOf = (s) => `First look in ${minutes(minutesOf(s.t, LINING))}`;

/** What every variant says the same way: a head and one line under it. */
export function wordsOf(s) {
  if (s.phase === "lining")
    return ["Lining up your photos", "You can put the phone down. Keep this page open and in front."];
  if (s.phase === "sharpening")
    return s.turning
      ? ["Resting while you look", "It goes on when you let go."]
      : ["Getting sharper by itself", "You can put the phone down. Keep this page open and in front."];
  if (s.phase === "paused") return ["Paused", "Nothing is lost. Look\u00a0round as long as you like."];
  if (s.phase === "returned") return ["Your splat is still here", "Go on where it stopped, or keep it like this."];
  if (s.out === "done") return ["Saved and exported", "Both files are in your downloads."];
  if (s.out === "busy") return ["Exporting", "One moment."];
  if (s.save === "done") return ["Saved", "You can also export it for other programs."];
  if (s.save === "busy") return ["Saving", "One moment."];
  if (s.end === "failed") return ["It had to stop early", "What you see is fine and can still be saved."];
  return ["Your splat is ready", s.end === "itself" ? "This is as sharp as it gets. Save it to keep it." : "Save it to keep it."];
}

/** The one main action of the moment: its label and what it does. */
export function mainOf(s, run) {
  if (s.phase === "sharpening") return { icon: "pause", label: "Pause", act: run.pause };
  if (s.phase === "paused") return { icon: "play", label: "Continue", act: run.goOn };
  if (s.phase === "returned") return { icon: "play", label: "Go on", act: run.goOn };
  if (s.phase !== "over") return null;
  if (s.save !== "done") return { icon: "save", label: s.save === "busy" ? "Saving" : "Save", act: run.save, busy: s.save === "busy" };
  if (s.out !== "done") return { icon: "out", label: s.out === "busy" ? "Exporting" : "Export splat", act: run.exportSplat, busy: s.out === "busy" };
  return null;
}

export const ICONS = {
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  save: '<path d="M12 4v11m-5-4.5l5 5 5-5M5 20h14"/>',
  out: '<path d="M12 15V4M7 8.5l5-5 5 5M5 13v7h14v-7"/>',
};
export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
