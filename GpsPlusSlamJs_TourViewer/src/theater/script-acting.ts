/**
 * How the text of a play is acted: who has a line in it, whose recordings are
 * heard meanwhile, who stays silent, and how long it will take.
 *
 * Sidecar: `script-acting.ts.md`.
 */

import { keptTakes, type TheaterScene } from "../theater-document";
import type { ScriptLine, SpokenLine } from "./play-script";
import { BREATH_S, createRun, lengthOf, type ScriptRun } from "./script-turns";
import { secondsByLine, voicesOf } from "./script-voices";
import { piecesOf, type SpeechBlock, type SpeechBlocks } from "./speech-lanes";

type TheaterTake = TheaterScene["takes"][number];

const linesOf = ({ parts = [] }: TheaterScene): readonly ScriptLine[] =>
  parts.flatMap(({ lines }) => lines);

const hasLines = (take: TheaterTake): boolean =>
  take.lines !== undefined && take.lines.length > 0;

const othersIn = (
  scene: TheaterScene,
  actorId: string,
): readonly TheaterTake[] => {
  const ids = new Set(scene.actors.map((actor) => actor.actorId));
  return keptTakes(scene).filter(
    (take) => take.actorId !== actorId && ids.has(take.actorId),
  );
};

/** Whether `actorId` is acted with the text: it has a line in it. */
export const isInText = (
  scene: TheaterScene,
  actorId: string | null,
): boolean => linesOf(scene).some((line) => line.actorId === actorId);

/** The recordings that are heard while `actorId` is acted with the text. */
export const heardTakes = (
  scene: TheaterScene,
  actorId: string,
): readonly TheaterTake[] => othersIn(scene, actorId).filter(hasLines);

/** A run through the text as `actorId`, `null` when the text has no line of
 *  that one. */
export function runFor(
  scene: TheaterScene,
  actorId: string | null,
): ScriptRun | null {
  if (actorId === null || !isInText(scene, actorId)) return null;
  const voiceS = secondsByLine(voicesOf(heardTakes(scene, actorId)));
  return createRun({ parts: scene.parts!, actorId, voiceS });
}

/** How long the whole text takes, seconds: recorded lines as long as they
 *  are, all others by estimate. */
export const expectedS = (run: ScriptRun): number =>
  run.lines.reduce(
    (sumS, _line, index) =>
      sumS + lengthOf(run, index) + (index === 0 ? 0 : BREATH_S),
    0,
  );

/** The last line that is over by second `untilS`, as counted by estimate; -1
 *  for none. */
export function reachedBy(run: ScriptRun, untilS: number): number {
  let s = 0;
  const over = run.lines.findIndex((_line, index) => {
    s += lengthOf(run, index) + (index === 0 ? 0 : BREATH_S);
    return s > untilS;
  });
  return (over < 0 ? run.lines.length : over) - 1;
}

/** Somebody else with lines in the text whose recording has none: it was
 *  acted without the text. */
export interface Improvised {
  readonly actorId: string;
  /** Their lines for this take when it has as many speeches, in their order;
   *  not true before somebody has looked at them. `null`: they stay silent. */
  readonly match: {
    readonly takeId: string;
    readonly lines: readonly SpokenLine[];
  } | null;
}

/** The speeches of a recording that are still heard in `take`: one that was
 *  cut away or silenced says no line. */
const heardIn = (
  take: TheaterTake,
  speeches: readonly SpeechBlock[],
): readonly SpeechBlock[] =>
  speeches.filter((one) =>
    piecesOf({ ...take, shownS: take.lengthS }, [one]).some(
      (piece) => piece.isShown,
    ),
  );

/** Who was improvised and has lines now. `speeches` are those that were found
 *  in each recording. Only one single take can be matched: nobody knows which
 *  of several says what. */
export function improvisedIn(
  scene: TheaterScene,
  actorId: string,
  speeches: SpeechBlocks,
): readonly Improvised[] {
  const all = othersIn(scene, actorId);
  const ids = [...new Set(all.map((take) => take.actorId))];
  return ids.flatMap((id): Improvised[] => {
    const takes = all.filter((take) => take.actorId === id);
    const lines = linesOf(scene).filter((line) => line.actorId === id);
    if (takes.some(hasLines) || lines.length === 0) return [];
    const [take] = takes;
    const said = heardIn(take!, speeches[take!.takeId] ?? []);
    const isMatch = takes.length === 1 && said.length === lines.length;
    if (!isMatch) return [{ actorId: id, match: null }];
    const matched = lines.map(({ id: lineId, text: words }, i): SpokenLine => {
      const { fromS, toS } = said[i]!;
      return { lineId, fromS, toS, words, by: "hand" };
    });
    return [{ actorId: id, match: { takeId: take!.takeId, lines: matched } }];
  });
}
