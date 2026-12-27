/**
 * Random runs through a script, as somebody goes through it on the page.
 */

import fc from "fast-check";
import {
  createRun,
  lengthOf,
  reduce,
  roleOf,
  type ScriptRun,
} from "../theater/script-turns";

/** "o" is said by the person, "s" by nobody: it passes in 1 s. Of all others there is a
 *  recording of 2 s. The id of a line is its number. */
export function runOf(play: string, now = 0): ScriptRun {
  const lines = [...play].map((actorId, i) => ({
    ...{ id: `${i}`, actorId, text: "Hm." },
  }));
  const voiced = lines.filter(({ actorId }) => !"os".includes(actorId));
  const run = createRun({
    ...{ parts: [{ lines }], actorId: "o" },
    voiceS: Object.fromEntries(voiced.map(({ id }) => [id, 2])),
  });
  return reduce(run, { type: "start", now });
}
/** What is said within `leadS` of the turn, for `longS`. */
interface Step {
  readonly type: "said" | "cut" | "again" | "back" | "pause" | "wait";
  readonly leadS: number;
  readonly longS: number;
  readonly restS: number;
  readonly isWhisper: boolean;
  readonly index: number;
}
export const tenths = (min: number, max: number) =>
  fc.integer({ min, max }).map((n) => n / 10);
const step: fc.Arbitrary<Step> = fc.record({
  type: fc.constantFrom(
    ...(["said", "said", "said", "said", "cut", "cut"] as const),
    ...(["again", "back", "back", "pause", "wait"] as const),
  ),
  leadS: fc.oneof(fc.constant(0), tenths(0, 40)),
  longS: tenths(4, 40),
  restS: fc.oneof(fc.constant(0), tenths(0, 40)),
  isWhisper: fc.boolean(),
  index: fc.nat({ max: 12 }),
});

/** Goes through a play as a page does. */
export function walk(play: string, startS: number, steps: readonly Step[]) {
  let now = startS;
  let run = runOf(play, now);
  for (const { type, leadS, longS, restS, isWhisper, index } of steps) {
    if (run.phase !== "line") break;
    if (roleOf(run, run.at) !== "own") {
      if (type === "cut") now = run.beganS! + 0.3 + leadS / 4;
      else if (type === "said") now = run.beganS! + lengthOf(run, run.at);
      else now += leadS;
      run = reduce(run, { type: "tick", now });
      if (type === "cut") run = reduce(run, { type, now });
    }
    const isOwn = run.phase === "line" && roleOf(run, run.at) === "own";
    if (type === "cut" && !isOwn) continue;
    const fromS = (run.beganS ?? now) + leadS;
    const voice = isOwn && !isWhisper ? { fromS, toS: fromS + longS } : null;
    if (isOwn) now = Math.max(now, fromS + longS + restS);
    if (type === "back") run = reduce(run, { type, index, now, voice });
    else if (type === "again") {
      run = reduce(run, { type, now, hasSpoken: !isWhisper });
    } else if (type === "pause") {
      run = reduce(run, { type, now, voice });
      now += 0.1 + restS;
      run = reduce(run, { type: "resume", now });
    } else if (type !== "wait" && isOwn) {
      run = reduce(run, { type: "said", now, voice });
    }
  }
  return run;
}
/** Plays of the actors in `cast`. */
export const playsOf = (cast: string) =>
  fc
    .array(fc.constantFrom(...cast), { minLength: 1, maxLength: 12 })
    .map((all) => all.join(""));
/** A play, the second at which it starts, and what the person does. */
export const walksOf = (cast: string) =>
  fc.tuple(
    ...[playsOf(cast), tenths(0, 30)],
    // A short one stops before the play is over.
    fc.oneof(
      fc.array(step, { maxLength: 12, size: "max" }),
      fc.array(step, { maxLength: 40, size: "max" }),
    ),
  );
