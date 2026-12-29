/**
 * What of a stored settings record (`tour-document-draft.ts`) the opened file
 * can neither show nor offer: the parts about stations, pictures and
 * characters it lacks, and - of a record no save of this browser wrote - the
 * parts it has already. The file may be an older one of the tour, so those
 * parts stay on the disk: every record written over this file carries them
 * (`settingsText`). One rule for both pages' drafts.
 *
 * @see settings-record-kept.ts.md
 */
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";

import { characterImageIds } from "./declared-characters.js";
import {
  differs,
  heldAgainst,
  settingsChanges,
  settingsOf,
} from "./settings-record-offer.js";
import { sameBeyondPose, type StationFrame } from "./tour-document.js";
import type { TourSettingsRecord } from "./tour-document-draft.js";

type Fields = Readonly<Record<string, unknown>>;

/** The kept parts, in the record's own shape and as they were stored; the
 *  fields a record holds as lists are lists here. */
export type KeptSettings = Fields;

/** The record's lists, each merged entry by entry. */
const LISTS = [
  "stations",
  "createdStations",
  "frames",
  "deletedStations",
  "handMadeStations",
] as const;

/** A record that a save of this browser wrote carries this field; a later
 *  change writes the record without it. */
const SAVED = "saved";

function fieldsOf(text: string | undefined): Fields {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return value !== null && typeof value === "object" ? (value as Fields) : {};
  } catch {
    return {};
  }
}

const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

/** The id of a list's entry: itself, or its `id`. */
function idOf(entry: unknown): unknown {
  return entry !== null && typeof entry === "object"
    ? (entry as { readonly id?: unknown }).id
    : entry;
}

/** `mine`, then the entries of `kept` with other ids. */
function union(mine: unknown, kept: unknown): readonly unknown[] {
  const ids = new Set(listOf(mine).map(idOf));
  return [...listOf(mine), ...listOf(kept).filter((e) => !ids.has(idOf(e)))];
}

/** A stored record over an opened file. */
export interface SettingsApart {
  /** What the page may offer: the record without the parts that are kept
   *  because the file lacks their station or picture. */
  readonly offered: TourSettingsRecord;
  /** What stays on the disk whatever the answer; null for nothing. */
  readonly kept: KeptSettings | null;
  /** The stations with changes of their own that the file lacks. */
  readonly stations: readonly string[];
}

/**
 * The stored record `text`, which reads as `record`, over `file`. `images`:
 * the pictures the file and the draft hold. `named`: the stations that items
 * kept beside it stand in.
 */
export function settingsApart(
  text: string | undefined,
  record: TourSettingsRecord,
  file: TourManifest,
  images: ReadonlySet<string>,
  named: ReadonlySet<string | undefined>,
): SettingsApart {
  const raw = fieldsOf(text);
  const unsaved = raw[SAVED] !== true;
  const theirs = settingsOf(file);
  const changes = settingsChanges(record, file);
  const inFile = new Set<unknown>(file.stations.map((s) => s.id));
  const made = new Set<unknown>(record.createdStations?.map((f) => f.id));
  const absent = (id: unknown): boolean => !inFile.has(id) && !made.has(id);
  const frames = new Map<unknown, StationFrame>(
    theirs.frames?.map((f) => [f.id, f]),
  );
  const read = new Map<unknown, StationFrame>(
    record.frames?.map((f) => [f.id, f]),
  );
  const away = (record.frames ?? []).filter((f) => absent(f.id));
  // One the file has, and of which the record says nothing else.
  const alike = (id: unknown): boolean => {
    const mine = read.get(id);
    const there = frames.get(id);
    return (
      mine !== undefined && there !== undefined && sameBeyondPose(mine, there)
    );
  };
  const lists: Readonly<Record<(typeof LISTS)[number], readonly unknown[]>> = {
    // Every station's place is in it, moved or not: like the details below, it
    // is kept as a whole, and only where none of it is offered.
    stations: listOf(raw["stations"]).filter(
      (p) => absent(idOf(p)) || (unsaved && changes.stations.length === 0),
    ),
    // One that did not read may name what a newer file holds.
    frames: listOf(raw["frames"]).filter((f) => {
      const id = idOf(f);
      return !read.has(id) || absent(id) || (unsaved && alike(id));
    }),
    createdStations: listOf(raw["createdStations"]).filter((f) => {
      const id = idOf(f);
      return !made.has(id) || (!inFile.has(id) && named.has(id as string));
    }),
    deletedStations: listOf(raw["deletedStations"]).filter(
      (id) => unsaved && absent(id),
    ),
    handMadeStations: listOf(raw["handMadeStations"]).filter(absent),
  };
  const castAway = characterImageIds(record.characters ?? []).some(
    (id) => !images.has(id),
  );
  const cover = record.details?.cover;
  const parts: Record<string, unknown> = Object.fromEntries(
    Object.entries(lists).filter(([, list]) => list.length > 0),
  );
  if (
    (cover !== undefined && !images.has(cover)) ||
    (unsaved && record.details !== undefined && changes.details.length === 0)
  ) {
    parts["details"] = raw["details"];
  }
  if (
    castAway ||
    (unsaved && record.characters !== undefined && changes.characters === 0)
  ) {
    parts["characters"] = raw["characters"];
  }
  const order = listOf(raw["order"]);
  if (
    order.some(absent) ||
    (unsaved && order.length > 0 && !changes.frames.reordered)
  ) {
    parts["order"] = order;
  }
  // Without its frames a record has no opinion about deletions and order.
  if (record.frames !== undefined && Object.keys(parts).length > 0) {
    parts["frames"] ??= [];
  }
  const { characters, ...rest } = record;
  return {
    offered: {
      ...rest,
      ...(castAway || characters === undefined ? {} : { characters }),
      ...(record.frames === undefined
        ? {}
        : { frames: record.frames.filter((f) => !absent(f.id)) }),
    },
    kept:
      Object.keys(parts).length === 0
        ? null
        : unsaved && !changes.noGps
          ? { ...parts, needsNoGps: record.needsNoGps }
          : parts,
    stations: away.map((f) => f.id),
  };
}

/** The details to store: the page's own, but for a cover that the opened file
 *  could not show and that nobody chose anew. */
function mergedDetails(
  mine: TourSettingsRecord["details"],
  kept: unknown,
  file: TourManifest | null,
): unknown {
  if (mine === undefined) return kept;
  const cover = (kept as TourSettingsRecord["details"])?.cover;
  return cover === undefined || mine.cover !== file?.cover
    ? mine
    : { ...mine, cover };
}

/**
 * The text to store for the page's `record` (null: it has none to keep) beside
 * what is `kept` from before; undefined when there is neither. `file`: the
 * opened one. `written`: the tour this page saved last, or null; a record that
 * it holds whole is marked as saved.
 */
export function settingsText(
  record: TourSettingsRecord | null,
  kept: KeptSettings | null,
  file: TourManifest | null,
  written: TourManifest | null,
): string | undefined {
  if (kept === null) {
    if (record === null) return undefined;
    const reached =
      written !== null &&
      !differs(heldAgainst(record, written), settingsOf(written));
    return JSON.stringify(reached ? { ...record, [SAVED]: true } : record);
  }
  const lists = LISTS.flatMap((key) => {
    if (record?.[key] === undefined && kept[key] === undefined) return [];
    // A station that the page has, whole or deleted, is no longer the kept one.
    const list = union(record?.[key], kept[key]);
    return [[key, list] as const];
  });
  const details = mergedDetails(record?.details, kept["details"], file);
  const characters =
    record?.characters === undefined
      ? kept["characters"]
      : union(record.characters, kept["characters"]);
  return JSON.stringify({
    ...kept,
    ...record,
    ...Object.fromEntries(lists),
    ...(details === undefined ? {} : { details }),
    ...(characters === undefined ? {} : { characters }),
  });
}

/** The stored record `text` once a save wrote `written`: marked when the file
 *  holds it whole, `record` being what it reads as; undefined for no change. */
export function markedSaved(
  text: string,
  record: TourSettingsRecord,
  written: TourManifest,
): string | undefined {
  if (
    fieldsOf(text)[SAVED] === true ||
    differs(heldAgainst(record, written), settingsOf(written))
  ) {
    return undefined;
  }
  return JSON.stringify({ ...fieldsOf(text), [SAVED]: true });
}
