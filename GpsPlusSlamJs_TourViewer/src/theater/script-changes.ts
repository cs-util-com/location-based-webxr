/**
 * Which lines of a script have other words now than they were spoken with.
 *
 * Sidecar: `script-changes.ts.md`.
 */

import { keptTakes, type TheaterScene } from "../theater-document";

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
