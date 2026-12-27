/**
 * What a take stores of a run through a script. One tape runs the whole time,
 * so failed tries and long waits are on it too. Rests that last another time
 * than they were recorded leave them out: the tape itself is never cut.
 *
 * Sidecar: `script-take.ts.md`.
 */

import type { Pause } from "./clip-time";
import type { SpokenLine } from "./play-script";
import {
  breathBefore,
  lengthOf,
  ownKept,
  reduce,
  type OwnSaid,
  type Said,
  type ScriptRun,
} from "./script-turns";
import { ROUNDING_S } from "./speech-lanes";
import { NATURAL_S } from "./speech-moves";

/** Nobody hears that a pause is shorter by less, seconds. */
const LEAST_S = 0.05;
/** Even where nothing is left of a rest it lasts this long: one of no length
 *  cannot be played. */
const NO_REST_S = 0.001;

export interface SpokenTake {
  /** The own lines that play, in order; seconds of the tape. */
  readonly lines: readonly SpokenLine[];
  /** As the pauses of a clip that plays the tape from its second 0. */
  readonly rests: readonly Pause[];
  /** How long that clip lasts: to the end of the last own line. Behind it
   *  there may be tries that count for nothing. */
  readonly lengthS: number;
  /** Later tries of lines that play with an older one: one clip cannot play
   *  what is on the tape in another order than in the script. */
  readonly newer: readonly SpokenLine[];
}

/** A line of somebody else as it was heard in a run. */
export interface HeardLine {
  readonly lineId: string;
  readonly actorId: string;
  /** Seconds after the start of the clip. */
  readonly atS: number;
  readonly lengthS: number;
}

/** For each line up to the last one that is kept the try that plays: of the
 *  last one the newest, of any other the last one before the next line began.
 *  So they are in the order of the script on the tape too, and where nobody
 *  went back and stopped too early they are what was said last. */
function chosenOf(run: ScriptRun): readonly Said[] {
  const last = reduce(run, { type: "end" }).said.at(-1);
  const chosen: Said[] = last ? [last] : [];
  for (let i = run.tries.length - 1; i >= 0; i--) {
    const one = run.tries[i]!;
    const next = chosen[0];
    if (next && one.index === next.index - 1 && one.beganS < next.beganS) {
      chosen.unshift(one);
    }
  }
  return chosen;
}

/** A place that the tape and the scene have in common. */
interface Mark {
  readonly tapeS: number;
  readonly sceneS: number;
}

/** When each chosen line sounds with nothing left out but failed tries. */
function untrimmed(run: ScriptRun, chosen: readonly Said[]): number[] {
  /** When the turn at hand is over, and the last recorded voice. */
  let turnEndS = 0;
  let voice = { atS: 0, endS: 0 };
  return chosen.map((one) => {
    const { index, role, beganS } = one;
    if (role === "own") {
      const turnS = one.cutS === undefined ? turnEndS : voice.atS + one.cutS;
      turnEndS = turnS + one.endS - beganS;
      return turnS + one.fromS - beganS;
    }
    // Whoever comes next waits for a voice that an own line cut into.
    const atS = Math.max(turnEndS, voice.endS) + breathBefore(run, index);
    turnEndS = atS + lengthOf(run, index);
    if (role === "voiced") voice = { atS, endS: turnEndS };
    return atS;
  });
}

function layOut(run: ScriptRun) {
  const chosen = chosenOf(run);
  const rests: Pause[] = [];
  const heard: HeardLine[] = [];
  /** Where the tape and the scene last had something in common. */
  let mark: Mark = { tapeS: 0, sceneS: 0 };
  /** How much was left out so far, and until when somebody was heard. */
  let shiftS = 0;
  let quietFromS = 0;
  /** How it is behind the last own line: what plays ends there. */
  let ended = { lengthS: 0, rests: 0 };

  untrimmed(run, chosen).forEach((plainS, i) => {
    const one = chosen[i]!;
    const isOwn = one.role === "own";
    const tapeS = isOwn ? one.fromS : one.beganS;
    const lengthS = isOwn ? one.toS - one.fromS : lengthOf(run, one.index);
    // Only quiet is waiting: while a voice sounds nothing is left out.
    const quietS = plainS - shiftS - quietFromS;
    if (quietS > NATURAL_S + LEAST_S) shiftS += quietS - NATURAL_S;
    // A line that cut in lies on the tape before the voice has ended.
    const earlyS = Math.max(0, mark.tapeS - tapeS);
    mark = { tapeS: mark.tapeS - earlyS, sceneS: mark.sceneS - earlyS };
    const recordedS = tapeS - mark.tapeS;
    // What follows at once on the tape cannot be parted, and what does not
    // needs a rest that can be played.
    const isApart = recordedS > ROUNDING_S;
    const atS = isApart
      ? Math.max(plainS - shiftS, mark.sceneS + NO_REST_S)
      : mark.sceneS;
    shiftS = plainS - atS;
    const restS = atS - mark.sceneS;
    if (isApart && Math.abs(restS - recordedS) > ROUNDING_S) {
      rests.push({ fromS: mark.tapeS, toS: tapeS, lengthS: restS });
    }
    mark = { tapeS: tapeS + lengthS, sceneS: atS + lengthS };
    quietFromS = Math.max(quietFromS, mark.sceneS);
    if (isOwn) ended = { lengthS: mark.sceneS, rests: rests.length };
    if (one.role === "voiced") {
      const { id: lineId, actorId } = run.lines[one.index]!;
      heard.push({ lineId, actorId, atS, lengthS });
    }
  });
  const { lengthS } = ended;
  return { chosen, rests: rests.slice(0, ended.rests), lengthS, heard };
}

const spoken = (run: ScriptRun, one: OwnSaid): SpokenLine => {
  const { id: lineId, text: words } = run.lines[one.index]!;
  return { lineId, fromS: one.fromS, toS: one.toS, words, by: "tap" };
};

/** What the person said, as a take stores it. `now` of every action has to be
 *  the second of the tape. */
export function spokenOf(run: ScriptRun): SpokenTake {
  const { chosen, rests, lengthS } = layOut(run);
  const own = chosen.filter((one) => one.role === "own");
  const newer = ownKept(run).filter(
    ({ index, beganS }) =>
      !own.some((one) => one.index === index && one.beganS === beganS),
  );
  return {
    ...{ rests, lengthS },
    lines: own.map((one) => spoken(run, one)),
    newer: newer.map((one) => spoken(run, one)),
  };
}

/** When the recorded lines of all others were heard, those that were heard to
 *  their end. */
export const heardOf = (run: ScriptRun): readonly HeardLine[] =>
  layOut(run).heard;
