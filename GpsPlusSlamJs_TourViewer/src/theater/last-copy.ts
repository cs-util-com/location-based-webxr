/**
 * What the page remembers of the last copy that was saved of a scene: when,
 * and of what, so that a change after it can be told.
 *
 * Sidecar: `last-copy.ts.md`.
 */

import {
  keptTakes,
  sceneToStore,
  type TheaterScene,
  type WaitingTake,
} from "../theater-document";
import { libraryIdOf } from "./own-figure";
import { undecidedTakes, type PageRootState } from "./page-slice";

/** Lies beside the scene. It is about this phone and travels in no file. */
export const COPY_FILE = "last-copy.json";

export interface LastCopy {
  readonly atMs: number;
  /** `contentMark` of the scene at that moment. */
  readonly of: string;
}

/** The same text for the same value, in whichever order it was put together:
 *  a scene that was read from the disk has another one, and its sums of
 *  seconds end in other digits. */
const inOrder = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) => {
    if (typeof part === "number") return Number(part.toFixed(6));
    return typeof part === "object" && part !== null && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part;
  });

/** A short mark of a text. Two scenes with the same one would only hide that
 *  something was changed since the last copy. */
function markOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");
  return `${hex(a)}${hex(b)}-${text.length}`;
}

/** A mark of what a copy of `scene` holds: how it is called, who plays and
 *  how, the own figures they are drawn as, the takes that play, those nobody has decided about with where they
 *  lie, how they are cropped, their pins and what is spoken in them, and the
 *  script with what is typed beside it. Of a take that cannot be read and of which nothing else is known,
 *  its id is in `unreadIds`: whether the copy has it nobody can say.
 *  What lies in the bin is not in a copy and does not count. */
export function contentMark(
  scene: TheaterScene,
  undecided: readonly WaitingTake[],
  unreadIds: readonly string[] = [],
): string {
  // Only what a person can have changed: the rest is put together anew when
  // their files are read.
  const known = undecided.map(({ takeId, startS, lengthS, ...more }) => {
    const { fromS = 0, pauses = [], pins = [], lines = [] } = more;
    return inOrder({ takeId, startS, lengthS, fromS, pauses, pins, lines });
  });
  const waiting = [...known, ...unreadIds].sort();
  const { name = null, actors, parts, typed, figures = [] } = scene;
  const kept = keptTakes(scene);
  const drawn = figures.filter(({ figureId }) =>
    actors.some((actor) => actor.libraryId === libraryIdOf(figureId)),
  );
  const all = [name, actors, kept, waiting, parts ?? null];
  // A scene without them keeps the mark that an older copy has.
  const more = [
    ...(drawn.length > 0 ? [drawn] : []),
    ...(typed === undefined ? [] : [typed]),
  ];
  return markOf(inOrder([...all, ...more]));
}

/** The same of the scene that is open, as it is now, with the takes that
 *  cannot be read: they go when the scene is deleted. */
export function markNow(s: PageRootState): string {
  const { unread, unusable } = s.page;
  const isKnown = new Set(unread.map((take) => take.takeId));
  return contentMark(
    sceneToStore(s.theater.document),
    [...undecidedTakes(s), ...unread],
    unusable.filter((takeId) => !isKnown.has(takeId)),
  );
}

/** What a file says of the last copy; `null` when it says nothing. */
export function lastCopyIn(text: string): LastCopy | null {
  let said: unknown;
  try {
    said = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof said !== "object" || said === null) return null;
  const { atMs, of } = said as Partial<Record<keyof LastCopy, unknown>>;
  const isTime =
    typeof atMs === "number" && !Number.isNaN(new Date(atMs).getTime());
  return isTime && typeof of === "string" ? { atMs, of } : null;
}
