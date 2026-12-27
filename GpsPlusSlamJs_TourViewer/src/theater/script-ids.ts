/**
 * Which line of an edited script is which line of the one before: a recording
 * belongs to the id of its line, so that has to outlive an edit.
 *
 * Sidecar: `script-ids.ts.md`.
 */

import type { ScriptLine, ScriptPart } from "./play-script";
import {
  nameKey,
  oneLine,
  textOf,
  type ReadLine,
  type ReadPart,
  type Speaker,
} from "./script-text";

/** A maker of ids that gives a used one so often is broken. */
const MOST_TRIES = 100;

/** Pairs of equal keys in the order of both lists, as many as there are:
 *  for each of `now` the place in `old`, or -1. */
function inOrder(old: readonly string[], now: readonly string[]): number[] {
  const width = now.length + 1;
  const most = new Uint16Array((old.length + 1) * width);
  for (let i = old.length - 1; i >= 0; i--) {
    for (let n = now.length - 1; n >= 0; n--) {
      most[i * width + n] =
        old[i] === now[n]
          ? most[(i + 1) * width + n + 1]! + 1
          : Math.max(most[(i + 1) * width + n]!, most[i * width + n + 1]!);
    }
  }
  const found = now.map(() => -1);
  for (let [i, n] = [0, 0]; i < old.length && n < now.length;) {
    if (old[i] === now[n]) found[n++] = i++;
    else if (most[(i + 1) * width + n]! >= most[i * width + n + 1]!) i++;
    else n++;
  }
  return found;
}

/** Lines that were moved: each gets the nearest one with the same key that is
 *  still free. */
function findMoved(
  old: readonly string[],
  now: readonly string[],
  found: number[],
): void {
  const taken = new Set(found);
  const free = new Map<string, number[]>();
  old.forEach((key, i) => {
    if (!taken.has(i)) free.set(key, [...(free.get(key) ?? []), i]);
  });
  now.forEach((key, n) => {
    const places = found[n] === -1 ? free.get(key) : undefined;
    if (places === undefined || places.length === 0) return;
    const far = (i: number): number => Math.abs(i - n);
    const nearest = places.reduce((a, b) => (far(b) < far(a) ? b : a));
    places.splice(places.indexOf(nearest), 1);
    found[n] = nearest;
  });
}

/** Lines with other words: between two neighbours that are still neighbours
 *  there are as many lines as before, and the same one says each. */
function findChanged(
  oldWho: readonly string[],
  nowWho: readonly string[],
  found: number[],
): void {
  const taken = new Set(found);
  for (let n = 0; n < found.length; n++) {
    if (found[n] !== -1) continue;
    let end = n;
    while (end < found.length && found[end] === -1) end++;
    const from = n === 0 ? 0 : found[n - 1]! + 1;
    const to = end === found.length ? oldWho.length : found[end]!;
    const places = Array.from({ length: end - n }, (_, k) => from + k);
    const isSame =
      to - from === places.length &&
      places.every((i, k) => !taken.has(i) && oldWho[i] === nowWho[n + k]);
    if (isSame) places.forEach((i, k) => (found[n + k] = i));
    n = end;
  }
}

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
  if (textOf(old, cast) === textOf(parts, cast)) return old;
  const before = old.flatMap(({ lines }) => lines);
  const now = parts.flatMap(({ lines }) => lines);
  // Two of one name are one in a text: a line stays with the one who had it.
  const speakers = new Map(
    cast.map(({ actorId, name }) => [
      actorId,
      cast.find((one) => nameKey(one.name) === nameKey(name))!.actorId,
    ]),
  );
  const whoOf = ({ actorId }: ReadLine): string => {
    if (actorId === null)
      throw new Error("a line of the script has no speaker");
    return speakers.get(actorId) ?? actorId;
  };
  const keyOf = (line: ReadLine): string =>
    JSON.stringify([whoOf(line), oneLine(line.text)]);
  const [oldKeys, nowKeys] = [before.map(keyOf), now.map(keyOf)];
  const found = inOrder(oldKeys, nowKeys);
  findMoved(oldKeys, nowKeys, found);
  findChanged(before.map(whoOf), now.map(whoOf), found);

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
