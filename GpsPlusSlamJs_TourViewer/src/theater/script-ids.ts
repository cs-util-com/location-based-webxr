/**
 * Which line of an edited script is which line of the one before: a recording
 * belongs to the id of its line, so that has to outlive an edit.
 *
 * Sidecar: `script-ids.ts.md`.
 */

import type { ScriptLine, ScriptPart } from "./play-script";
import { pairsOf } from "./script-pairs";
import {
  labelOf,
  nameKey,
  textOf,
  type ReadLine,
  type ReadPart,
  type Speaker,
} from "./script-text";

/** A maker of ids that gives a used one so often is broken. */
const MOST_TRIES = 100;

/** `parts` with ids: a line that was there in `old` keeps its own, and with it
 *  what the text does not say. `old` itself when nothing has changed.
 *  Throws for a line that nobody of the cast says, and when `newId` gives only
 *  ids that are used. */
export function withIds(
  old: readonly ScriptPart[],
  parts: readonly ReadPart[],
  cast: readonly Speaker[],
  newId: () => string,
): readonly ScriptPart[] {
  const now = parts.flatMap(({ lines }) => lines);
  // Two of one name are one in a text: a line stays with the one who had it.
  const firstOf = new Map(
    [...cast].reverse().map((one) => [nameKey(labelOf(one)), one.actorId]),
  );
  const speakers = new Map(
    cast.map((one) => [one.actorId, firstOf.get(nameKey(labelOf(one)))!]),
  );
  const whoOf = ({ actorId }: ReadLine): string => {
    if (actorId === null)
      throw new Error("a line of the script has no speaker");
    return speakers.get(actorId) ?? actorId;
  };
  const spoken = (line: ReadLine) => ({ who: whoOf(line), text: line.text });
  // Before the texts are compared: a name that nobody has may be the id that
  // stands for a figure in the other one.
  const spokenNow = now.map(spoken);
  if (textOf(old, cast) === textOf(parts, cast)) return old;
  const before = old.flatMap(({ lines }) => lines);
  const found = pairsOf(before.map(spoken), spokenNow);

  const used = new Set(before.map(({ id }) => id));
  const freshId = (): string => {
    for (let i = 0; i < MOST_TRIES; i++) {
      const id = newId();
      if (id === "" || used.has(id)) continue;
      used.add(id);
      return id;
    }
    throw new Error("no new id for a line of the script");
  };
  const lineOf = (line: ReadLine, was: ScriptLine | undefined): ScriptLine => {
    const { text, note } = line;
    if (was === undefined) {
      return {
        ...{ id: freshId(), actorId: whoOf(line), text },
        ...(note !== undefined && { note }),
      };
    }
    const { note: _note, ...rest } = was;
    return { ...rest, text, ...(note !== undefined && { note }) };
  };
  let n = 0;
  return parts.map(({ lines }) => ({
    lines: lines.map((line) => {
      const place = found[n++]!;
      return lineOf(line, before[place]);
    }),
  }));
}
