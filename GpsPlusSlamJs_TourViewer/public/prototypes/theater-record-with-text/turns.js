// Whose turn it is, and what ends it. An own line ends by the person's tap and
// by nothing else; a recorded voice ends with its sound; a line that nobody has
// recorded passes at an estimated pace. Pure: the clock comes in, seconds.
import { secondsOf } from "../theater-prompter/pace.js";

/** What a line without a voice passes with. */
export const SYLLABLES_PER_S = 4;
/** Between the tap and the next voice, and between two lines of others. */
export const BREATH_S = 0.35;
/** A tap so soon after an own line came was meant for something else. */
const SETTLE_S = 0.3;
/** A shorter line cannot be read. */
const LEAST_S = 1;

/**
 * @param {{ lines: object[], who: string, voiceS: Record<number, number> }} what
 *   `voiceS`: by line, how long its recorded voice is
 * @returns a run. `said` are the lines that are over, in order:
 *   `{ index, role, beganS, endS }`, an own one with its voice `fromS`, `toS`.
 *   `spare` are own lines of an earlier try that nothing has replaced yet.
 */
export function createRun({ lines, who, voiceS }) {
  return Object.freeze({ lines, who, voiceS, phase: "ready", at: 0, beganS: null, said: [], spare: [] });
}

export function roleOf({ who, voiceS }, line) {
  if (line.who === who) return "own";
  return voiceS[line.index] === undefined ? "silent" : "voiced";
}

/** How long a line lasts, or for an own one how long it takes by estimate. */
export const lengthOf = (run, line) =>
  run.voiceS[line.index] ?? Math.max(LEAST_S, secondsOf(line.text, SYLLABLES_PER_S));

/** The quiet between line `index` and the one before it. An own line has none:
 *  the person decides when to begin. */
export const breathBefore = (run, index) => {
  const line = run.lines[index];
  return index === 0 || !line || roleOf(run, line) === "own" ? 0 : BREATH_S;
};

const isOwnTurn = (run) => run.phase === "line" && roleOf(run, run.lines[run.at]) === "own";
const has = (entries, index) => entries.some((e) => e.index === index);

function enter(run, at, beganS) {
  return at < run.lines.length ? { ...run, phase: "line", at, beganS } : { ...run, phase: "done", at, beganS: null };
}

/** The line at hand is over at `endS`. */
function finish(run, endS, voice) {
  const { at, beganS } = run;
  const role = roleOf(run, run.lines[at]);
  // Where no voice was found all of it is kept: a whisper is not thrown away.
  const own = role === "own" ? { fromS: voice?.fromS ?? beganS, toS: voice?.toS ?? endS, isHeard: Boolean(voice) } : {};
  const said = [...run.said, { index: at, role, beganS, endS, ...own }];
  const spare = run.spare.filter((e) => e.index !== at);
  return enter({ ...run, said, spare }, at + 1, endS + breathBefore(run, at + 1));
}

/** Goes back to line `index`; what was said from there on is kept in reserve. */
function backTo(run, index, now) {
  const later = run.said.filter((e) => e.index >= index && e.role === "own");
  const spare = [...run.spare.filter((e) => !has(later, e.index)), ...later];
  return enter({ ...run, said: run.said.filter((e) => e.index < index), spare }, index, now);
}

/**
 * @param {{ type: "start"|"tick"|"said"|"again"|"pause"|"resume"|"end",
 *   now?: number, voice?: { fromS, toS }|null, hasSpoken?: boolean }} action
 *   `voice`: where the voice of the own line at hand lies; `hasSpoken`: whether
 *   something of it was heard yet
 */
export function reduce(run, { type, now, voice = null, hasSpoken = false }) {
  switch (type) {
    case "start":
      return run.phase === "ready" ? enter(run, 0, now) : run;
    case "tick": {
      let next = run;
      while (next.phase === "line" && !isOwnTurn(next)) {
        const endS = next.beganS + lengthOf(next, next.lines[next.at]);
        if (now < endS) break;
        next = finish(next, endS, null);
      }
      return next;
    }
    case "said":
      return isOwnTurn(run) && now - run.beganS >= SETTLE_S ? finish(run, now, voice) : run;
    case "again": {
      if (run.phase !== "line") return run;
      if (isOwnTurn(run) && hasSpoken) return { ...run, beganS: now };
      const last = run.said.findLast((e) => e.role === "own");
      return last ? backTo(run, last.index, now) : { ...run, beganS: isOwnTurn(run) ? now : run.beganS };
    }
    case "pause": {
      if (run.phase !== "line") return run;
      const half = isOwnTurn(run) && voice && !has(run.spare, run.at);
      const entry = { index: run.at, role: "own", beganS: run.beganS, endS: now, ...voice, isHeard: true };
      return { ...run, phase: "paused", beganS: null, spare: half ? [...run.spare, entry] : run.spare };
    }
    case "resume":
      return run.phase === "paused" ? enter(run, run.at, now) : run;
    case "end": {
      const rest = run.spare.filter((e) => !has(run.said, e.index));
      return {
        ...run,
        phase: "done",
        beganS: null,
        said: [...run.said, ...rest].sort((a, b) => a.index - b.index),
        spare: [],
      };
    }
    default:
      return run;
  }
}

/** Every own line that a stop would keep now. */
export const ownKept = (run) => reduce(run, { type: "end" }).said.filter((e) => e.role === "own");

export const nextOf = (run) => run.lines[run.at + 1] ?? null;

/** The next own line behind the one at hand, or null. */
export const nextOwn = (run) => run.lines.find((l) => l.index > run.at && l.who === run.who) ?? null;

/** Seconds until the own turn; null while it is there or when none comes. */
export function untilOwn(run, now) {
  const own = nextOwn(run);
  if (run.phase !== "line" || isOwnTurn(run) || !own) return null;
  const between = run.lines.slice(run.at + 1, own.index);
  const restS = run.beganS + lengthOf(run, run.lines[run.at]) - now;
  return Math.max(0, restS) + between.reduce((sum, l) => sum + BREATH_S + lengthOf(run, l), 0);
}
