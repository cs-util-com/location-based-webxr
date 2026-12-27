/**
 * Whose turn it is in a play that is recorded with its text, and what ends it.
 * An own line ends by the person's tap and by nothing else. A recorded voice
 * ends with its sound, or an own line cuts in and it speaks on below that. A
 * line that nobody has recorded passes at an estimated pace. The clock comes
 * in, seconds.
 *
 * Sidecar: `script-turns.ts.md`.
 */

import type { ScriptLine, ScriptPart } from "./play-script";
import { secondsOf } from "./script-pace";
import type { VoiceSpan } from "./voice-span";

/** Between the tap and the next voice, and between two lines of others. */
export const BREATH_S = 0.35;
/** A tap so soon after an own line came was meant for something else. */
const SETTLE_S = 0.3;
/** A shorter line cannot be read. */
const LEAST_S = 1;

type Role = "own" | "voiced" | "silent";

/** A line that is over. */
interface Over {
  readonly index: number;
  readonly beganS: number;
  readonly endS: number;
}
export interface OwnSaid extends Over {
  readonly role: "own";
  /** Where its voice lies; all of the turn when none was found. */
  readonly fromS: number;
  readonly toS: number;
  readonly isHeard: boolean;
  /** It cut in so long after the voice before it began. */
  readonly cutS?: number;
  /** Nobody said that it was over: the run was stopped or went back in it. */
  readonly isHalf?: true;
}
interface OtherSaid extends Over {
  readonly role: "voiced" | "silent";
  /** The run was stopped, over or went back before this voice, which an own
   *  line had cut into, came to its end: `endS` was not reached. */
  readonly isHalf?: true;
}
export type Said = OwnSaid | OtherSaid;

export interface ScriptRun {
  /** All lines, part after part; an `index` counts them from 0. */
  readonly lines: readonly ScriptLine[];
  /** Who is acted. */
  readonly actorId: string;
  /** By the id of a line, how long its recorded voice is. */
  readonly voiceS: Readonly<Record<string, number>>;
  readonly phase: "ready" | "line" | "paused" | "done";
  /** The line at hand. */
  readonly at: number;
  readonly beganS: number | null;
  /** The lines that are over, in order. */
  readonly said: readonly Said[];
  /** Own lines of an earlier try that nothing has replaced yet. */
  readonly spare: readonly OwnSaid[];
  /** Every try of every line that was ever kept, in the order of the clock. */
  readonly tries: readonly Said[];
  /** The own line at hand cut in so long after the voice before it began. */
  readonly cutS: number | null;
  /** The voice that an own line cut into. It sounds on to its end, below own
   *  lines and while the next line waits for it. */
  readonly over: Over | null;
}

export type ScriptAction =
  | { readonly type: "start" | "tick" | "cut" | "resume"; readonly now: number }
  /** `voice`: where the voice of the own line at hand lies. */
  | {
      readonly type: "said" | "pause";
      readonly now: number;
      readonly voice?: VoiceSpan | null;
    }
  /** `index`: the said own line to go back to. */
  | {
      readonly type: "back";
      readonly now: number;
      readonly index: number;
      readonly voice?: VoiceSpan | null;
    }
  /** `hasSpoken`: something of the own line at hand was heard already. */
  | {
      readonly type: "again";
      readonly now: number;
      readonly hasSpoken: boolean;
    }
  /** `voice`: what was said so far of the own line at hand; it is kept only
   *  together with `now`. */
  | {
      readonly type: "end";
      readonly now?: number;
      readonly voice?: VoiceSpan | null;
    };

export const createRun = ({
  parts,
  actorId,
  voiceS,
}: {
  readonly parts: readonly ScriptPart[];
  readonly actorId: string;
  readonly voiceS: Readonly<Record<string, number>>;
}): ScriptRun => ({
  lines: parts.flatMap(({ lines }) => lines),
  ...{ actorId, voiceS, phase: "ready", at: 0, beganS: null },
  ...{ said: [], spare: [], tries: [], cutS: null, over: null },
});

type Play = Pick<ScriptRun, "lines" | "actorId" | "voiceS">;

const isOwnLine = ({ lines, actorId }: Play, index: number): boolean =>
  lines[index]?.actorId === actorId;

/** Who says line `index`: the person, a recording, or nobody yet. */
export function roleOf(run: Play, index: number): Role {
  if (isOwnLine(run, index)) return "own";
  const line = run.lines[index];
  return line && Object.hasOwn(run.voiceS, line.id) ? "voiced" : "silent";
}

/** How long line `index` lasts, or by estimate when no voice of it is there. */
export function lengthOf(run: Play, index: number): number {
  const line = run.lines[index];
  if (line === undefined) return 0;
  return Object.hasOwn(run.voiceS, line.id)
    ? run.voiceS[line.id]!
    : Math.max(LEAST_S, secondsOf(line.text));
}

/** The quiet between line `index` and the one before it. An own line has none:
 *  the person decides when to begin. */
export const breathBefore = (run: Play, index: number): number =>
  index === 0 || index >= run.lines.length || isOwnLine(run, index)
    ? 0
    : BREATH_S;

/** A run whose line at hand goes on. */
type Running = ScriptRun & { readonly beganS: number };
const isRunning = (run: ScriptRun): run is Running => run.phase === "line";
const isOwnTurn = (run: ScriptRun): run is Running =>
  isRunning(run) && isOwnLine(run, run.at);

const has = (entries: readonly Over[], index: number): boolean =>
  entries.some((e) => e.index === index);
const isOwn = (e: Said): e is OwnSaid => e.role === "own";

function enter(run: ScriptRun, at: number, beganS: number): ScriptRun {
  const isLine = at < run.lines.length;
  return {
    ...{ ...run, at, cutS: null, over: isLine ? run.over : null },
    ...{ phase: isLine ? "line" : "done", beganS: isLine ? beganS : null },
  };
}

/** The voice that an own line cut into is stopped at `now`. Where it had not
 *  ended, what is said of it tells so. */
function hushed(run: ScriptRun, now: number): ScriptRun {
  const { over } = run;
  if (over === null) return run;
  const mark = <T extends Said>(e: T): T =>
    now < over.endS && e.index === over.index && e.beganS === over.beganS
      ? { ...e, isHalf: true }
      : e;
  const tries = run.tries.map(mark);
  const said = run.said.map((e) => tries[run.tries.indexOf(e)]!);
  return { ...run, said, tries, over: null };
}

/** The own line at hand as it is kept when it is over at `endS`. Where no voice
 *  was found all of it is kept: a whisper is not thrown away. */
const ownSaid = (
  { at, beganS, cutS }: Running,
  endS: number,
  voice: VoiceSpan | null,
): OwnSaid => ({
  ...{ index: at, role: "own", beganS, endS, isHeard: voice !== null },
  ...{ fromS: voice?.fromS ?? beganS, toS: voice?.toS ?? endS },
  ...(cutS !== null && { cutS }),
});

/** The line at hand is over at `endS`. */
function finish(
  run: Running,
  endS: number,
  voice: VoiceSpan | null,
): ScriptRun {
  const { at, beganS } = run;
  const role = roleOf(run, at);
  const entry: Said =
    role === "own"
      ? ownSaid(run, endS, voice)
      : { index: at, role, beganS, endS };
  const next = {
    ...run,
    said: [...run.said, entry],
    spare: run.spare.filter((e) => e.index !== at),
    tries: [...run.tries, entry],
  };
  // Whoever comes next waits for a voice that an own line cut into.
  const freeS =
    run.over && !isOwnLine(run, at + 1) ? Math.max(endS, run.over.endS) : endS;
  const isLast = at + 1 === run.lines.length;
  return enter(
    isLast ? hushed(next, endS) : next,
    at + 1,
    freeS + breathBefore(run, at + 1),
  );
}

/** Where an own line is begun again: one that cut in only together with the
 *  voice it lies over. */
const startOf = (index: number, cutS: number | null | undefined): number =>
  cutS === null || cutS === undefined ? index : index - 1;

/** What was said so far of the own line at hand, kept in reserve instead of an
 *  older half try. */
function withHalf(
  run: ScriptRun,
  now: number,
  voice: VoiceSpan | null,
): ScriptRun {
  if (!isOwnTurn(run) || voice === null) return run;
  if (run.spare.some((e) => e.index === run.at && !e.isHalf)) return run;
  const half: OwnSaid = { ...ownSaid(run, now, voice), isHalf: true };
  return {
    ...run,
    spare: [...run.spare.filter((e) => e.index !== run.at), half],
    tries: [...run.tries, half],
  };
}

/** Goes back to line `index`; what was said from there on is kept in reserve. */
function backTo(run: ScriptRun, index: number, now: number): ScriptRun {
  const quiet = hushed(run, now);
  const later = run.said.filter(isOwn).filter((e) => e.index >= index);
  const spare = [...run.spare.filter((e) => !has(later, e.index)), ...later];
  const said = quiet.said.filter((e) => e.index < index);
  return enter({ ...quiet, said, spare }, index, now);
}

function tick(run: ScriptRun, now: number): ScriptRun {
  let next = run;
  while (isRunning(next) && !isOwnLine(next, next.at)) {
    const endS: number = next.beganS + lengthOf(next, next.at);
    if (now < endS) break;
    next = finish(next, endS, null);
  }
  return next;
}

function cut(run: ScriptRun, now: number): ScriptRun {
  if (!canCut(run) || now - run.beganS < SETTLE_S) return run;
  const { at, beganS } = run;
  const endS = beganS + lengthOf(run, at);
  if (now >= endS) return tick(run, now);
  return {
    ...finish(run, endS, null),
    ...{ beganS: now, cutS: now - beganS, over: { index: at, beganS, endS } },
  };
}

function again(run: ScriptRun, now: number, hasSpoken: boolean): ScriptRun {
  if (!isRunning(run)) return run;
  if (run.cutS !== null) return backTo(run, startOf(run.at, run.cutS), now);
  if (isOwnTurn(run) && hasSpoken) return { ...hushed(run, now), beganS: now };
  const last = run.said.filter(isOwn).at(-1);
  if (last) return backTo(run, startOf(last.index, last.cutS), now);
  return isOwnTurn(run) ? { ...run, beganS: now } : run;
}

function pause(
  run: ScriptRun,
  now: number,
  voice: VoiceSpan | null,
): ScriptRun {
  if (!isRunning(run)) return run;
  const at = startOf(run.at, run.cutS);
  const kept = hushed(withHalf(run, now, voice), now);
  return {
    ...{ ...kept, phase: "paused", at, beganS: null, cutS: null },
    said: kept.said.filter((e) => e.index < at),
  };
}

function end(run: ScriptRun): ScriptRun {
  const rest = run.spare.filter((e) => !has(run.said, e.index));
  const said = [...run.said, ...rest].sort((a, b) => a.index - b.index);
  return { ...run, phase: "done", beganS: null, said, spare: [] };
}

/** The run after `action`; the same object when that changes nothing. */
export function reduce(run: ScriptRun, action: ScriptAction): ScriptRun {
  switch (action.type) {
    case "start":
      return run.phase === "ready" ? enter(run, 0, action.now) : run;
    case "tick":
      return tick(run, action.now);
    case "said":
      return isOwnTurn(run) && action.now - run.beganS >= SETTLE_S
        ? finish(run, action.now, action.voice ?? null)
        : run;
    case "cut":
      return cut(run, action.now);
    case "back": {
      const { now, index, voice = null } = action;
      const entry = run.said.filter(isOwn).find((e) => e.index === index);
      return isRunning(run) && entry
        ? backTo(withHalf(run, now, voice), startOf(index, entry.cutS), now)
        : run;
    }
    case "again":
      return again(run, action.now, action.hasSpoken);
    case "pause":
      return pause(run, action.now, action.voice ?? null);
    case "resume":
      return run.phase === "paused" ? enter(run, run.at, action.now) : run;
    case "end": {
      const { now, voice = null } = action;
      if (now === undefined) return end(run);
      return end(hushed(withHalf(run, now, voice), now));
    }
  }
}

/** Whether an own line may begin before the line at hand has ended: that has
 *  to be a recorded voice, and the own line has to come right behind it. */
export const canCut = (run: ScriptRun): run is Running =>
  isRunning(run) &&
  roleOf(run, run.at) === "voiced" &&
  isOwnLine(run, run.at + 1);

/** The recorded voice that sounds at `now`, or `null`: also in the breath
 *  before a line, unless the voice before it still sounds. */
export function soundingAt(
  run: ScriptRun,
  now: number,
): Pick<Over, "index" | "beganS"> | null {
  if (!isRunning(run)) return null;
  if (run.over && now < run.over.endS) return run.over;
  const { at: index, beganS } = run;
  return now >= beganS && roleOf(run, index) === "voiced"
    ? { index, beganS }
    : null;
}

/** Every own line that a stop would keep now. */
export const ownKept = (run: ScriptRun): readonly OwnSaid[] =>
  end(run).said.filter(isOwn);

/** Seconds until the own turn; `null` while it is there or when none comes. */
export function untilOwn(run: ScriptRun, now: number): number | null {
  if (!isRunning(run) || isOwnLine(run, run.at)) return null;
  let restS = Math.max(0, run.beganS + lengthOf(run, run.at) - now);
  for (let i = run.at + 1; i < run.lines.length; i++) {
    if (isOwnLine(run, i)) return restS;
    restS += BREATH_S + lengthOf(run, i);
  }
  return null;
}
