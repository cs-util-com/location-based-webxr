/**
 * What is asked of a person who acts with the text of the play at this moment:
 * what the place under the thumb does, and how far the words are.
 *
 * Sidecar: `script-hud.ts.md`.
 */

import { called, calledFirst } from "./actor-words";
import { piecesOf } from "./script-pace";
import {
  canCut,
  lengthOf,
  reduce,
  roleOf,
  soundingAt,
  untilOwn,
  type ScriptRun,
} from "./script-turns";

/** So long before the own turn it is announced. */
const NEXT_S = 2;

export interface ScriptHud {
  readonly thumb: {
    /** `wait`: a tap does nothing. */
    readonly is: "said" | "cut" | "wait";
    readonly words: string;
    readonly hint: string;
  };
  readonly canSayAgain: boolean;
  /** The line at hand, for somebody who hears the page. */
  readonly spoken: string;
}

/** `nameOf` gives the name of an actor, or "" for one that nobody knows. */
export function hudOf(
  run: ScriptRun,
  now: number,
  nameOf: (actorId: string) => string,
): ScriptHud {
  const line = run.lines[run.at];
  const isOwn = roleOf(run, run.at) === "own";
  const who = line ? nameOf(line.actorId) : "";
  return {
    thumb: isOwn
      ? { is: "said", words: "Done", hint: cutInto(run, now, nameOf) }
      : waiting(run, now, who),
    canSayAgain: reduce(run, { type: "again", now, hasSpoken: true }) !== run,
    spoken: line ? `${isOwn ? "Your line" : who}: ${line.text}` : "",
  };
}

/** Who still speaks below the own line at hand. */
function cutInto(
  run: ScriptRun,
  now: number,
  nameOf: (actorId: string) => string,
): string {
  const on = soundingAt(run, now);
  const line = on && run.lines[on.index];
  return line
    ? `${calledFirst(nameOf(line.actorId))} speaks on`
    : "Tap when you have said it";
}

function waiting(run: ScriptRun, now: number, who: string): ScriptHud["thumb"] {
  if (canCut(run)) {
    return {
      is: "cut",
      words: "Cut in",
      hint: `${calledFirst(who)} speaks on`,
    };
  }
  const untilS = untilOwn(run, now);
  if (untilS === null) {
    const words = "That was your last line";
    return { is: "wait", words, hint: "The take ends with the text" };
  }
  const isNext = untilS <= NEXT_S;
  const hint = who === "" ? "Listen" : `Listen to ${called(who)}`;
  return { is: "wait", words: isNext ? "You are next" : hint, hint: "" };
}

/** How many of the words of the line at hand (`piecesOf`) have been said by
 *  `now`. None of an own line: only the person knows how fast they speak. */
export function litOf(run: ScriptRun, now: number): number {
  const line = run.lines[run.at];
  if (!line || run.beganS === null || roleOf(run, run.at) === "own") return 0;
  const pieces = piecesOf(line.text);
  const part = (now - run.beganS) / lengthOf(run, run.at);
  const atS = part * (pieces.at(-1)?.toS ?? 0);
  return pieces.filter(({ fromS }) => fromS < atS).length;
}
