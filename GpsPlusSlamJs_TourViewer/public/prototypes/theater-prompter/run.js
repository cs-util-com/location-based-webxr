// The way through the play: which line it is, whose, since when, and what
// makes it go on. A plain state and one pure `reduce`; the clock and what the
// ear heard come in with each action.
import { countSounds, isRateKnown, pausesS, rateOf, secondsOf } from "./pace.js";

/** The count-in before a part: three beats. */
export const COUNT_S = 2.4;
/** A line that cuts in begins so long before the one ahead of it ends. */
export const OVERLAP_S = 0.7;
/** Between two lines of others, and after an own one. */
const GAP_S = 0.35;
/** A shorter line cannot be read. */
const LEAST_S = 1;
/** Kept around a voice, so that its first and last sound are not clipped. */
const EDGE = { before: 0.15, after: 0.2 };
/** An attempt is never empty. */
const SHORTEST_S = 0.05;

export const WAYS = ["waits", "pace", "tap"];

/**
 * @param {{ lines: object[], who: string, voiceS?: Record<number, number>, way: string }} what
 *   `voiceS`: by line, how long its recorded voice is
 */
export function createRun({ lines, who, voiceS = {}, way }) {
  return Object.freeze({ lines, who, voiceS, way, phase: "part", at: 0, beganS: null, attempts: [], backs: 0 });
}

export function roleOf({ who, voiceS }, line) {
  if (line.who === who) return "own";
  if (line.who === "player") return "cue";
  return voiceS[line.index] === undefined ? "silent" : "voiced";
}

/** The person's groups of vowels a second, as far as they are known. */
const samplesOf = (run) => run.attempts.map((a) => a.sample).filter(Boolean);
export const rateIn = (run) => rateOf(samplesOf(run));
export const knowsRate = (run) => isRateKnown(samplesOf(run));

/** How long a line lasts: its voice, or else what it takes to say it. */
export const lengthOf = (run, line) => run.voiceS[line.index] ?? Math.max(LEAST_S, secondsOf(line.text, rateIn(run)));

const isCutOff = (run, line) => {
  const next = run.lines[line.index + 1];
  return next?.cutsIn === true && next.part === line.part;
};

/** When the clock ends the line at hand; Infinity when it does not. */
function endS(run) {
  const line = run.lines[run.at];
  if (roleOf(run, line) === "own" && run.way !== "pace") return Infinity;
  return run.beganS + lengthOf(run, line) - (isCutOff(run, line) ? OVERLAP_S : 0);
}

function enter(run, at, now, gap = 0) {
  const line = run.lines[at];
  if (!line) return { ...run, phase: "done", at, beganS: null };
  if (at > 0 && line.part !== run.lines[at - 1].part) return { ...run, phase: "part", at, beganS: null };
  return { ...run, phase: "line", at, beganS: now + gap };
}

/** What the attempt at an own line tells of the person's rate, or null. */
function sampleOf(run, line, by, now, heard) {
  if (isCutOff(run, line)) return null;
  const sounds = countSounds(line.text);
  if (heard) return { sounds, seconds: heard.toS - heard.fromS - pausesS(line.text) };
  return by === "tap" && run.way === "tap" ? { sounds, seconds: now - run.beganS - pausesS(line.text) } : null;
}

function finish(run, by, now, heard) {
  const line = run.lines[run.at];
  const role = roleOf(run, line);
  const isCut = isCutOff(run, line);
  const before = run.attempts.at(-1);
  const least = before ? before.toS - OVERLAP_S : -Infinity;
  let fromS = Math.max(least, Math.min(run.beganS, now));
  let toS = now;
  if (role === "own" && heard) {
    fromS = Math.max(fromS, heard.fromS - EDGE.before);
    toS = Math.min(now, heard.toS + EDGE.after);
  }
  // Two lines at once: this one is still heard while the next one begins.
  if (isCut && by !== "tap") toS = now + OVERLAP_S;
  const attempt = {
    index: line.index,
    role,
    by,
    way: role === "own" ? run.way : null,
    fromS,
    toS: Math.max(toS, fromS + SHORTEST_S),
    /** How long the person waited after the last word. */
    waitS: role === "own" && heard ? Math.max(0, now - heard.toS) : null,
    sample: role === "own" ? sampleOf(run, line, by, now, heard) : null,
  };
  const next = run.lines[run.at + 1];
  const isMine = next && roleOf(run, next) === "own";
  // An own line is there at once: the person decides when to begin.
  const gap = isMine || next?.cutsIn ? 0 : GAP_S;
  return enter({ ...run, attempts: [...run.attempts, attempt] }, run.at + 1, now, gap);
}

/**
 * @param {{ type: "start"|"tick"|"next"|"said"|"back"|"pause"|"resume"|"way",
 *   now?: number, heard?: { fromS, toS, saidS }|null, way?: string }} action
 *   `heard` is what the ear has of the line at hand
 */
export function reduce(run, action) {
  const { type, now, heard = null } = action;
  switch (type) {
    case "way":
      return { ...run, way: action.way };
    case "start":
      return run.phase === "part" ? { ...run, phase: "count", beganS: now } : run;
    case "tick": {
      if (run.phase === "count") {
        const due = run.beganS + COUNT_S;
        return now < due ? run : { ...run, phase: "line", beganS: Math.max(due, now - 0.1) };
      }
      let next = run;
      while (next.phase === "line" && now >= endS(next)) next = finish(next, "time", endS(next), next === run ? heard : null);
      return next;
    }
    case "next":
      return run.phase === "line" ? finish(run, "tap", now, heard) : run;
    case "said":
      return run.phase === "line" && roleOf(run, run.lines[run.at]) === "own" ? finish(run, "voice", now, heard) : run;
    case "back": {
      if (run.phase !== "line") return run;
      const isFirst = run.at === 0 || run.lines[run.at - 1].part !== run.lines[run.at].part;
      const at = isFirst ? run.at : run.at - 1;
      const attempts = run.attempts.filter((a) => a.index < at);
      return { ...run, at, beganS: now, attempts, backs: run.backs + 1 };
    }
    case "pause":
      return run.phase === "line" || run.phase === "count" ? { ...run, phase: "paused", beganS: null } : run;
    case "resume":
      return run.phase === "paused" ? { ...run, phase: "line", beganS: now } : run;
    default:
      return run;
  }
}

/** The next own line of this part, from the line at `at` on, or null. */
export function nextOwn(run, at = run.at + 1) {
  const { part } = run.lines[run.at] ?? {};
  return run.lines.find((l) => l.index >= at && l.part === part && l.who === run.who) ?? null;
}

/** Until the person's next line in this part: `{ seconds, lines }`; null while
 *  it is their turn or when none comes any more. */
export function turnIn(run, now) {
  if (run.phase !== "line" || roleOf(run, run.lines[run.at]) === "own") return null;
  const own = nextOwn(run);
  if (!own) return null;
  const between = run.lines.slice(run.at + 1, own.index);
  const rest = between.reduce((sum, l) => sum + GAP_S + lengthOf(run, l) - (isCutOff(run, l) ? OVERLAP_S : 0), 0);
  return { seconds: Math.max(0, endS(run) - now) + rest, lines: between.length + 1 };
}
