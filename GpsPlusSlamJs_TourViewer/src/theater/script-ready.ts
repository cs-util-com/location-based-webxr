/**
 * What a person is told before a take with the text of the play begins: how
 * long it is, where it will end when it is too long, and who stays silent.
 *
 * Sidecar: `script-ready.ts.md`.
 */

import { keptTakes, type TheaterScene } from "../theater-document";
import { called, calledFirst } from "./actor-words";
import { nameOf } from "./pin-view";
import { expectedS, improvisedIn, reachedBy, runFor } from "./script-acting";
import { roleOf, type ScriptRun } from "./script-turns";
import { voicesOf } from "./script-voices";
import type { SpeechBlocks } from "./speech-lanes";
import type { SpokenLine } from "./play-script";
import { clock } from "./timeline";

const inWords = new Intl.ListFormat("en");
/** So many words tell which line is meant. */
const SHOWN_WORDS = 6;

export interface TextReady {
  readonly text: string;
  /** How long the take will probably be, seconds. */
  readonly lengthS: number;
  /** Whose recording can be laid beside their lines; `null` for nobody. */
  readonly matchId: string | null;
}

type Asked = readonly [TheaterScene, string, SpeechBlocks, number];
/** The last answer: it is asked for with every frame, and the text is long. */
let known: { readonly asked: Asked; readonly is: TextReady | null } | null =
  null;

/** What is to be said before `actorId` is recorded with the text; `null` for
 *  somebody without a line. `longestS`: no take is longer. */
export function textReady(...asked: Asked): TextReady | null {
  if (known === null || known.asked.some((one, i) => one !== asked[i])) {
    known = { asked, is: readyOf(...asked) };
  }
  return known.is;
}

function readyOf(
  ...[scene, actorId, speeches, longestS]: Asked
): TextReady | null {
  const run = runFor(scene, actorId);
  if (run === null) return null;
  const lengthS = expectedS(run);
  const improvised = improvisedIn(scene, actorId, speeches);
  const names = improvised.map((one) => called(nameOf(scene, one.actorId)));
  const all = inWords.format(names);
  const isOne = names.length === 1;
  const parts = [
    lengthS > longestS
      ? tooLong(run, lengthS, longestS)
      : `The text runs along, about ${clock(lengthS)}.`,
    names.length === 0
      ? ""
      : `${all.replace(/^the /, "The ")} ${isOne ? "was" : "were"} recorded without the text and ${isOne ? "stays" : "stay"} silent in this take.`,
  ];
  return {
    text: parts.filter(Boolean).join(" "),
    lengthS: Math.min(lengthS, longestS),
    matchId: improvised.find((one) => one.match !== null)?.actorId ?? null,
  };
}

function tooLong(run: ScriptRun, lengthS: number, longestS: number): string {
  const minutes = `${longestS / 60} minutes`;
  const start = `The text takes about ${clock(lengthS)}, and a take is ${minutes} at most.`;
  const last = run.lines
    .slice(0, reachedBy(run, longestS) + 1)
    .filter((_line, index) => roleOf(run, index) === "own")
    .at(-1);
  if (last === undefined) {
    return `${start} Probably none of your lines fits in it.`;
  }
  const words = last.text.split(/\s+/);
  const shown = words.slice(0, SHOWN_WORDS).join(" ");
  const more = words.length > SHOWN_WORDS ? "…" : "";
  return `${start} It will probably end with your line “${shown}${more}”`;
}

export interface TextMatch {
  readonly actorId: string;
  readonly name: string;
  readonly takeId: string;
  readonly lines: readonly SpokenLine[];
  /** One behind the other: the second of the scene at which it is heard. */
  readonly rows: readonly {
    readonly atS: number;
    readonly at: string;
    readonly words: string;
  }[];
}

/** The recording of `matchId` beside the lines it could be; `null` when it is
 *  none of them. */
export function textMatch(
  scene: TheaterScene,
  actorId: string,
  matchId: string,
  speeches: SpeechBlocks,
): TextMatch | null {
  const all = improvisedIn(scene, actorId, speeches);
  const match = all.find((one) => one.actorId === matchId)?.match;
  const take = keptTakes(scene).find((one) => one.takeId === match?.takeId);
  if (!match || !take) return null;
  const voices = voicesOf([{ ...take, lines: match.lines }]);
  const rows = match.lines.flatMap(({ lineId, words }) => {
    const atS = voices.get(lineId)?.atS;
    return atS === undefined ? [] : [{ atS, at: clock(atS), words }];
  });
  const { takeId, lines } = match;
  const name = calledFirst(nameOf(scene, matchId));
  return { actorId: matchId, name, takeId, lines, rows };
}
