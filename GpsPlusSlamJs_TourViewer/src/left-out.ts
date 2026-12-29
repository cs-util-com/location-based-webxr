/**
 * What a saved draft keeps without offering it over the opened file, as the
 * pages count it and say it. Which changes these are is the draft's rule
 * (`authoring-draft.ts` `draftLeftOut`, `settings-record-kept.ts`).
 *
 * @see left-out.ts.md
 */

/** What a page tells that it keeps without offering it over the opened file:
 *  changed items the file lacks, changed items it has in another version
 *  (`DraftLeftOut`), items whose own file it lacks, and changed stations it
 *  lacks (`settings-record-kept.ts`). */
export const LEFT_OUT_KINDS = [
  "gone",
  "changed",
  "fileless",
  "stations",
] as const;
export type LeftOutKind = (typeof LEFT_OUT_KINDS)[number];

/** The kept things a page tells of, by their ids. */
export type LeftOut = Readonly<Record<LeftOutKind, readonly string[]>>;

export const NOTHING_LEFT_OUT: LeftOut = {
  gone: [],
  changed: [],
  fileless: [],
  stations: [],
};

/** How many of each kind there are, without the kinds that have none. */
export interface LeftOutCount {
  readonly kind: LeftOutKind;
  readonly count: number;
}

export function leftOutCounts(leftOut: LeftOut): LeftOutCount[] {
  return LEFT_OUT_KINDS.map((kind) => ({
    kind,
    count: leftOut[kind].length,
  })).filter(({ count }) => count > 0);
}

/** `leftOut` without the item `id`: the creator changed it here. */
export function withoutLeftOut(leftOut: LeftOut, id: string): LeftOut {
  const without = (ids: readonly string[]) => ids.filter((i) => i !== id);
  return {
    ...leftOut,
    gone: without(leftOut.gone),
    changed: without(leftOut.changed),
    fileless: without(leftOut.fileless),
  };
}

/** What a page says about `count` things it keeps without offering them.
 *  No line claims that something newer replaced them: nothing tells an older
 *  file of the tour from one that was changed elsewhere. */
export function leftOutLine(kind: LeftOutKind, count: number): string {
  const one = count === 1;
  const n = String(count);
  switch (kind) {
    case "gone":
      return one
        ? "1 item you changed is not in this file. Your change is kept and comes back with the file of the tour that has the item."
        : `${n} items you changed are not in this file. Your changes are kept and come back with the file of the tour that has the items.`;
    case "changed":
      return one
        ? "1 item you changed has another version in this file. Your change is kept and comes back with the file you made it in, unless you change the item here."
        : `${n} items you changed have other versions in this file. Your changes are kept and come back with the file you made them in, unless you change the items here.`;
    case "fileless":
      return one
        ? "1 item is not in this file, because its sound or picture is missing here. It comes back with the file of the tour that has it."
        : `${n} items are not in this file, because their sounds or pictures are missing here. They come back with the file of the tour that has them.`;
    case "stations":
      return one
        ? "1 station you changed is not in this file. Your change is kept and comes back with the file of the tour that has the station."
        : `${n} stations you changed are not in this file. Your changes are kept and come back with the file of the tour that has the stations.`;
  }
}
