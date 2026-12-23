/**
 * Which row of a model's notes or sections a text belongs to that was typed
 * for one of them and is not in the tour (pure). The format gives a note
 * and a section no id: its field names it by its place in the list
 * (`note-title:1`), which is another row's once a row above is deleted. So
 * a kept text remembers the list it was typed in, and is followed from
 * there to the list as it is now, or given up when its row cannot be told.
 *
 * @see kept-rows.ts.md
 */
import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-manifest";

import { posedEntryOf } from "../../placement/placeables.js";
import { sameJson } from "../../same-json.js";

/** The rows a field can name by their place, and how each is called. */
const ROW_FIELDS = {
  "note-title": { list: "annotations", what: "title", row: "note" },
  "note-text": { list: "annotations", what: "text", row: "note" },
  "section-name": { list: "sections", what: "name", row: "section" },
} as const;

type RowField = keyof typeof ROW_FIELDS;

const isRowField = (name: string): name is RowField =>
  Object.hasOwn(ROW_FIELDS, name);

/** A note or a section: where it stands, and its words. */
type Row = Readonly<Record<string, unknown>>;

/** The row of the model `selected` a text was typed for. */
export interface KeptRow {
  readonly selected: string;
  readonly field: RowField;
  readonly index: number;
  /** The whole list as it was then. */
  readonly rows: readonly Row[];
}

/** The rows of the model `id` that `field` counts in; null for a tour
 *  without the model. */
function rowsOf(
  stations: readonly TourStation[],
  id: string,
  field: RowField,
): readonly Row[] | null {
  for (const station of stations) {
    const block = posedEntryOf(station, id)?.block;
    if (block?.kind !== "model") continue;
    const rows: readonly object[] = block[ROW_FIELDS[field].list] ?? [];
    return rows as readonly Row[];
  }
  return null;
}

/** The row the field `field` of `selected` names; null for a field that
 *  names no row by its place, or a row the tour lacks. */
export function keptRowOf(
  stations: readonly TourStation[],
  selected: string,
  field: string,
): KeptRow | null {
  const match = /^([a-z-]+):(\d+)$/.exec(field);
  const name = match?.[1] ?? "";
  if (!isRowField(name)) return null;
  const rows = rowsOf(stations, selected, name);
  const index = Number(match?.[2]);
  if (rows === null || index >= rows.length) return null;
  return { selected, field: name, index, rows };
}

/** Whether `a` and `b`, at the same place in their lists, are one row that
 *  was edited: it stands where it stood, or still has all its words. */
function edited(a: Row, b: Row | undefined): boolean {
  if (b === undefined) return false;
  const spot = ({ position, normal }: Row) => ({ position, normal });
  const words = ({ position: _p, normal: _n, ...rest }: Row) => rest;
  return sameJson(spot(a), spot(b)) || sameJson(words(a), words(b));
}

/**
 * `row` in the tour as it is now, with the list of now; null when it is
 * not there, or two rows could be it; "elsewhere" for a tour without the
 * model.
 */
export function followRow(
  stations: readonly TourStation[],
  row: KeptRow,
): KeptRow | "elsewhere" | null {
  const now = rowsOf(stations, row.selected, row.field);
  if (now === null) return "elsewhere";
  const was = row.rows;
  if (was.length === now.length && was.every((r, i) => edited(r, now[i]))) {
    return { ...row, rows: now };
  }
  const own = was[row.index];
  const once = (rows: readonly Row[]) =>
    rows.filter((r) => sameJson(r, own)).length === 1;
  return once(was) && once(now)
    ? { ...row, index: now.findIndex((r) => sameJson(r, own)), rows: now }
    : null;
}

/** The field that names `row` now. */
export function fieldOfRow(row: KeptRow): string {
  return `${row.field}:${String(row.index)}`;
}

/** What is said for a text whose row is gone. */
export function rowGoneWords(row: KeptRow): string {
  const { what, row: kind } = ROW_FIELDS[row.field];
  return `The ${what} typed for ${kind} ${String(row.index + 1)} was not kept: that ${kind} was deleted or changed.`;
}
