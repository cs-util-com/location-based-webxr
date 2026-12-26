/**
 * What the page remembers of the last copy that was saved of a scene: when,
 * and of what, so that a change after it can be told.
 *
 * Sidecar: `last-copy.ts.md`.
 */

import { keptTakes, type TheaterScene } from "../theater-document";
import type { PageRootState } from "./page-slice";

/** Lies beside the scene. It is about this phone and travels in no file. */
export const COPY_FILE = "last-copy.json";

export interface LastCopy {
  readonly atMs: number;
  /** `contentMark` of the scene at that moment. */
  readonly of: string;
}

/** The same text for the same value, in whichever order it was put together:
 *  a scene that was read from the disk has another one. */
const inOrder = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    typeof part === "object" && part !== null && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  );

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
 *  how, the takes that play, those nobody has decided about, and the script.
 *  What lies in the bin is not in a copy and does not count. */
export function contentMark(
  scene: TheaterScene,
  undecided: readonly string[],
): string {
  const waiting = [...undecided].sort();
  const { name = null, actors, parts } = scene;
  // `leftAtS` says no more than where the two takes lie. A copy from before
  // it was stored is one of the same scene.
  const kept = keptTakes(scene).map(({ leftAtS: _, ...take }) => take);
  const script = parts === undefined ? [] : [parts];
  return markOf(inOrder([name, actors, kept, waiting, ...script]));
}

/** The same of the scene that is open, as it is now. */
export function markNow({ theater, page }: PageRootState): string {
  const { scene, draft } = theater.document;
  const undecided = [...page.waiting, ...(draft === null ? [] : [draft])];
  return contentMark(
    scene,
    undecided.map((take) => take.takeId),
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
