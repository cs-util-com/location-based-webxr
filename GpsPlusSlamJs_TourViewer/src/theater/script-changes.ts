/**
 * Which lines of a script have other words now than they were spoken with, and
 * which new line is one that a take has spoken already.
 *
 * Sidecar: `script-changes.ts.md`.
 */

import {
  keptTakes,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import type { ScriptPart } from "./play-script";

/** What can be heard of `words`: no signs, capitals or spaces. */
const heard = (words: string): string =>
  words
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** The ids of the lines that a take of the scene says with other words. */
export function spokenOtherwise(scene: TheaterScene): ReadonlySet<string> {
  const texts = new Map(
    (scene.parts ?? []).flatMap(({ lines }) =>
      lines.map(({ id, text }) => [id, heard(text)] as const),
    ),
  );
  const spoken = keptTakes(scene).flatMap((take) => take.lines ?? []);
  const others = spoken.filter(({ lineId, words }) => {
    const text = texts.get(lineId);
    return text !== undefined && text !== heard(words);
  });
  return new Set(others.map(({ lineId }) => lineId));
}

/** `parts` in which each line that is not of `known` has the id of one that was
 *  spoken in `takes`, by the same actor with the same words, and that the
 *  script has no more: its recording belongs to it again. Of several the one
 *  of the first take. */
export function withSpokenIds(
  parts: readonly ScriptPart[],
  known: ReadonlySet<string>,
  takes: readonly Pick<NewTake, "actorId" | "lines">[],
): readonly ScriptPart[] {
  const used = new Set(
    parts.flatMap(({ lines }) => lines.map((line) => line.id)),
  );
  const keyOf = (actorId: string, words: string): string =>
    `${actorId} ${heard(words)}`;
  const gone = new Map<string, string[]>();
  for (const { actorId, lines = [] } of takes) {
    for (const { lineId, words } of lines) {
      if (used.has(lineId) || heard(words) === "") continue;
      const key = keyOf(actorId, words);
      gone.set(key, [...(gone.get(key) ?? []), lineId]);
    }
  }
  if (gone.size === 0) return parts;
  return parts.map(({ lines }) => ({
    lines: lines.map((line) => {
      if (known.has(line.id)) return line;
      const ids = gone.get(keyOf(line.actorId, line.text)) ?? [];
      const id = ids.find((one) => !used.has(one));
      if (id === undefined) return line;
      used.add(id);
      return { ...line, id };
    }),
  }));
}
