/**
 * What of a stored settings record the opened file cannot show, and how the
 * next write of the record keeps it: one rule for both pages' drafts.
 *
 * WHY. The record is written whole, and every file of a tour opens the same
 * draft. An older file cannot show a station whose sound it lacks, a cover
 * whose photo it lacks, or a change of a station it never had. A write that
 * held only what the page shows would take these away from the newer file.
 *
 * @see unoffered-settings.ts.md
 */

import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { heldAgainst, settingsChanges } from "./settings-record-offer.js";
import {
  storedFrames,
  type TourSettingsRecord,
} from "./tour-document-draft.js";

/** What a write of the record has to keep. */
export interface UnofferedSettings {
  /** The record as read, its lists cut to what the opened file cannot show. A
   *  frame that did not read against that file is here as it was stored. */
  readonly rest: TourSettingsRecord;
  /** The cover the page shows: another one than recorded where the file has no
   *  picture for that. */
  readonly coverShown: string | undefined;
  /** There is something the opened file cannot show, so no save over that file
   *  has it: the record is not marked as saved. */
  readonly unseen: boolean;
}

type Named = { readonly id: string };
const idsOf = (list: readonly Named[] = []): string[] =>
  list.map(({ id }) => id);

/** What of the stored `text` the opened tour `file` (with the files the draft
 *  holds) cannot show: `record` is the text as read, `offered` the record as
 *  this open offers it. Undefined without a record that reads. */
export function unofferedSettings(
  text: string | undefined,
  record: TourSettingsRecord | undefined,
  offered: TourSettingsRecord | undefined,
  file: TourManifest,
): UnofferedSettings | undefined {
  if (text === undefined || record === undefined) return undefined;
  const frames = storedFrames(text, "frames");
  const createdStations = storedFrames(text, "createdStations");
  const { stations = [], deletedStations = [], order = [] } = record;
  const inFile = new Set(idsOf(file.stations));
  const pictures = new Set(idsOf(file.assets));
  const read = new Set(
    [record.frames, record.createdStations].flatMap((list) => idsOf(list)),
  );
  // Stations a Restore adds: from then on the page's own record names them.
  const added = new Set(idsOf(offered?.createdStations));
  if (offered !== undefined) {
    for (const id of settingsChanges(offered, file).frames.added) added.add(id);
  }
  const unread = [...frames, ...createdStations].some((f) => !read.has(f.id));
  const away = (id: string): boolean => !(inFile.has(id) || added.has(id));
  const hidden = ({ id }: Named): boolean => away(id) || !read.has(id);
  const rest = {
    ...record,
    frames: frames.filter(hidden),
    createdStations: createdStations.filter(hidden),
    // A frame is put back without its pose, so an added station's stays too.
    stations: stations.filter((s) => !inFile.has(s.id)),
    deletedStations: deletedStations.filter(away),
    order: order.some(away) ? order : [],
    characters: (record.characters ?? []).filter((c) => !pictures.has(c.image)),
  };
  const coverShown = heldAgainst(record, file).details?.cover;
  return {
    rest,
    coverShown,
    unseen:
      unread ||
      coverShown !== record.details?.cover ||
      rest.characters.length > 0 ||
      [...idsOf([...rest.frames, ...rest.createdStations, ...stations])]
        .concat(rest.deletedStations, rest.order)
        .some(away),
  };
}

/** `mine`, and those of `kept` that neither it nor `named` names. */
function joined<T extends Named>(
  mine: readonly T[] = [],
  kept: readonly T[] = [],
  named: readonly string[] = [],
): T[] {
  const taken = new Set([...idsOf(mine), ...named]);
  return [...mine, ...kept.filter(({ id }) => !taken.has(id))];
}

/** `next`, the record a page writes, with what the opened file could not show;
 *  a part that `next` names itself stands as it has it. */
export function withUnoffered(
  next: TourSettingsRecord,
  unoffered: UnofferedSettings | undefined,
): TourSettingsRecord {
  if (unoffered === undefined) return next;
  const { rest, coverShown, unseen } = unoffered;
  const gone = next.deletedStations ?? [];
  const lists = {
    stations: joined(next.stations, rest.stations),
    createdStations: joined(next.createdStations, rest.createdStations, gone),
    deletedStations: [...new Set([...gone, ...(rest.deletedStations ?? [])])],
    order: next.order ?? rest.order ?? [],
    characters: joined(next.characters, rest.characters),
  };
  const cover = rest.details?.cover;
  // A cover left as the page showed it is no choice of a cover.
  const details =
    cover !== undefined && next.details?.cover === coverShown
      ? { ...(next.details ?? rest.details), cover }
      : (next.details ?? rest.details);
  return {
    ...next,
    ...Object.fromEntries(
      Object.entries(lists).filter(([, list]) => list.length > 0),
    ),
    ...(unseen ? { frames: joined(next.frames, rest.frames, gone) } : {}),
    ...(details === undefined ? {} : { details }),
  };
}
