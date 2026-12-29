/**
 * What of a stored settings record the opened file cannot show, kept in a
 * field of its own (`waits`): one rule for both pages' drafts.
 *
 * WHY. The record is written whole, and every file of a tour opens the same
 * draft. An older file cannot show a station whose sound it lacks, a cover
 * whose photo it lacks, or a change of a station it never had. A write that
 * held only what the page shows would take these away from the newer file.
 * They stand apart from the page's own part, because a save over the older
 * file has that part and not these: the one is marked and goes with its save,
 * the other stays (`draft-saves.ts`).
 *
 * @see unoffered-settings.ts.md
 */

import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { heldAgainst, settingsChanges } from "./settings-record-offer.js";
import { detailsOf } from "./tour-details-form.js";
import {
  parseSettingsRecord,
  settingsRecordText,
  storedFrames,
  type TourSettingsRecord,
} from "./tour-document-draft.js";
import type { StationFrame } from "./tour-document.js";

/** The lists of a record whose entries name what a file can lack. */
const LISTS = [
  "frames",
  "createdStations",
  "stations",
  "deletedStations",
  "order",
  "characters",
] as const;
type List = (typeof LISTS)[number];
type Entry = string | { readonly id: string; readonly image?: string };
type Lists = { readonly [L in List]?: readonly Entry[] };

/** What waits for a file that can show it, as it was stored. */
interface WaitingSettings extends Lists {
  readonly cover?: string | undefined;
  readonly since?: readonly string[] | undefined;
}

/** The record as it is stored. */
interface StoredRecord extends TourSettingsRecord {
  /** The newest save of the file this was made over; in `waits`, of every such
   *  file. A tour file that names them all came after: a station it lacks was
   *  taken out of the tour. Absent when a file named no save. */
  readonly since?: readonly string[];
  readonly waits?: WaitingSettings;
}

/** A stored record as one open reads it. */
export interface OpenedSettings {
  readonly text?: string | undefined;
  /** What the opened file can show: the page's own part. */
  readonly shown?: TourSettingsRecord | undefined;
  readonly waits?: WaitingSettings | undefined;
  /** The cover the page shows before any choice. */
  readonly coverShown?: string | undefined;
}

const idOf = (entry: Entry): string =>
  typeof entry === "string" ? entry : entry.id;
const idsOf = (list: readonly Entry[] = []): string[] => list.map(idOf);

/** `part`'s lists, each with the entries that `keeps` says. */
function cut(
  part: Lists,
  keeps: (id: string, list: List, entry: Entry) => boolean,
): Lists {
  return Object.fromEntries(
    LISTS.flatMap((list) => {
      const kept = part[list]?.filter((e) => keeps(idOf(e), list, e));
      return kept === undefined ? [] : [[list, kept]];
    }),
  );
}

/** The lists of `kept` without what `mine` names itself. An order is one word
 *  about all of them. */
function besides(mine: Lists, kept: Lists): Lists {
  const named = (list: List) => idsOf(mine[list]);
  return cut(kept, (id, list) =>
    list === "order"
      ? named(list).length === 0
      : ![...named(list), ...named("deletedStations")].includes(id),
  );
}

/** `part`'s lists over `file`, without the changes of stations taken out of the
 *  tour since (`StoredRecord.since`). A station made here was in no file yet,
 *  and one with a story may hold the creator's own items: an offer names
 *  these. */
function standing(part: WaitingSettings, file: TourManifest): Lists {
  const { since = [], frames = [] } = part;
  if (since.length === 0 || !since.every((id) => file.saves?.includes(id)))
    return cut(part, () => true);
  const told = (frames as readonly StationFrame[]).filter(
    (f) => f.children.length > 0,
  );
  const here = new Set(
    [file.stations, part.createdStations, told].flatMap((l) => idsOf(l)),
  );
  return cut(part, (id, list) => list === "characters" || here.has(id));
}

/** The stored record as one again, for `file`, whose pictures `pictured`
 *  tells. A cover or a character without one stays out (`far`): offered, it
 *  would read as gone. Where the page's own part went with its save, the rest
 *  is as `file` says. */
function rejoined(
  { waits, ...stored }: StoredRecord,
  file: TourManifest,
  pictured: (list: List, entry: Entry) => boolean,
): {
  readonly own: StoredRecord;
  readonly record: TourSettingsRecord;
  readonly far: WaitingSettings;
} {
  const own: TourSettingsRecord & Lists = {
    ...stored,
    ...(standing(stored, file) as TourSettingsRecord),
  };
  if (waits === undefined) return { own, record: own, far: {} };
  const kept = besides(own, standing(waits, file));
  const near = cut(kept, (_id, list, entry) => pictured(list, entry));
  const { cover } = waits;
  const covers = file.assets.some((a) => a.id === cover);
  return {
    own: { ...own, waits },
    record: {
      ...own,
      needsNoGps: own.needsNoGps ?? file.needsNoGps === true,
      // The deletions and the order count only beside it.
      frames: own.frames ?? [],
      ...Object.fromEntries(
        LISTS.flatMap((list) => {
          const more = near[list] ?? [];
          const mine = own[list] ?? (list === "characters" && file[list]) ?? [];
          return more.length === 0 ? [] : [[list, [...(mine || []), ...more]]];
        }),
      ),
      ...(covers && cover !== undefined
        ? { details: { ...(own.details ?? detailsOf(file)), cover } }
        : {}),
    },
    far: {
      ...cut(kept, (_id, list, entry) => !pictured(list, entry)),
      ...(covers || cover === undefined ? {} : { cover }),
    },
  };
}

/** Whether `part` says anything about a station. */
const ofStations = (part: Lists): boolean =>
  LISTS.some((list) => list !== "characters" && (part[list]?.length ?? 0) > 0);

/** `waits` without its empty parts; undefined when nothing is left. */
function filled({
  since,
  ...parts
}: WaitingSettings): WaitingSettings | undefined {
  const some = Object.entries(parts).filter(
    ([, part]) => part !== undefined && part.length > 0,
  );
  if (some.length === 0) return undefined;
  const left: WaitingSettings = Object.fromEntries(some);
  return since !== undefined && ofStations(left) ? { ...left, since } : left;
}

/** `since` of the stations that wait now, `hidden`: the own part's when it names
 *  one of them, and that of what waited before when it has others. */
function sinceOf(own: StoredRecord, hidden: Lists): string[] | undefined {
  const named = (id: string, list: List) => idsOf(own[list]).includes(id);
  const from = [
    ...(ofStations(cut(hidden, named)) ? [own.since] : []),
    ...(ofStations(besides(own, hidden)) ? [own.waits?.since] : []),
  ];
  return from.includes(undefined)
    ? undefined
    : [...new Set(from.flatMap((ids) => ids ?? []))];
}

/** The stored record `text` for the opened tour `file` (with the files the
 *  draft holds), taken apart. `offersCreated`: this open offers the stations
 *  the page created though nothing else about them is work (`addsStations`).
 *  `onLost`: as for `parseSettingsRecord`. */
export function openSettings(
  text: string | undefined,
  file: TourManifest,
  offersCreated: boolean,
  onLost?: (what: "record" | "frame") => void,
): OpenedSettings {
  const pictures = new Set(idsOf(file.assets));
  const pictured = (list: List, entry: Entry): boolean =>
    list !== "characters" ||
    (typeof entry !== "string" && pictures.has(entry.image ?? ""));
  let own: StoredRecord | undefined;
  let whole = text;
  let far: WaitingSettings = {};
  try {
    const stored = JSON.parse(text ?? "null") as StoredRecord;
    const joined = rejoined(stored, file, pictured);
    whole = settingsRecordText(joined.record);
    ({ own, far } = joined);
  } catch {
    // None, or not all of it reads: said by the reader below.
  }
  const record = parseSettingsRecord(whole, file, onLost);
  if (whole === undefined || record === undefined)
    return { text, coverShown: file.cover };
  const inFile = new Set(idsOf(file.stations));
  const read = new Set(
    [record.frames, record.createdStations].flatMap((list) => idsOf(list)),
  );
  // Stations a Restore adds: from then on the page's own part names them.
  const changes = settingsChanges(record, file).frames;
  const added = new Set([
    ...changes.added,
    ...(offersCreated ? idsOf(record.createdStations) : []),
  ]);
  const away = (id: string): boolean => !inFile.has(id) && !added.has(id);
  const turned = record.order?.some(away) === true;
  const shows = (id: string, list: List, entry: Entry): boolean => {
    if (list === "characters") return pictured(list, entry);
    if (list === "order") return !turned;
    const frame = list === "frames" || list === "createdStations";
    return !away(id) && (!frame || read.has(id));
  };
  const hidden = cut(
    {
      ...record,
      frames: storedFrames(whole, "frames"),
      createdStations: storedFrames(whole, "createdStations"),
    },
    (...entry) => !shows(...entry),
  );
  const held = heldAgainst(record, file);
  const cover = record.details?.cover;
  const waits = filled({
    ...hidden,
    characters: [...(hidden.characters ?? []), ...(far.characters ?? [])],
    cover: held.details?.cover === cover ? far.cover : cover,
    since: sinceOf(own ?? record, hidden),
  });
  // An offer has the characters as the page recorded them, whole, and an order
  // of its own that moves stations of this file.
  const wholes: List[] = ["characters"];
  if (own?.order !== undefined && changes.reordered) wholes.push("order");
  const shown = {
    ...held,
    ...(cut(
      record,
      (id, list, entry) => wholes.includes(list) || shows(id, list, entry),
    ) as TourSettingsRecord),
  };
  // No own part, and nothing that waited shows here.
  const nothing =
    own !== undefined &&
    own.needsNoGps === undefined &&
    shown.details === undefined &&
    LISTS.every((list) => !shown[list]?.length);
  return {
    text,
    shown: nothing ? undefined : shown,
    waits,
    coverShown: shown.details === undefined ? file.cover : shown.details.cover,
  };
}

/** `own`, the record as the page's document has it, with the details and the
 *  characters of the stored one where the page says nothing about them. */
export function withShown(
  own: TourSettingsRecord,
  { shown }: OpenedSettings,
): TourSettingsRecord {
  const details = own.details ?? shown?.details;
  const characters = own.characters ?? shown?.characters;
  return {
    ...own,
    ...(details === undefined ? {} : { details }),
    ...(characters === undefined ? {} : { characters }),
  };
}

/** `opened` once the page writes `own`: another cover than the one it showed is
 *  the creator's choice, and the one that waits is over. It stays over when the
 *  first one is chosen again. */
export function coverChosen(
  opened: OpenedSettings,
  own: TourSettingsRecord,
): OpenedSettings {
  const { waits, coverShown } = opened;
  if (waits?.cover === undefined || own.details === undefined) return opened;
  if (own.details.cover === coverShown) return opened;
  const { cover: _over, ...rest } = waits;
  return { ...opened, waits: filled(rest) };
}

/** `opened` once its offer was deleted: what the offer did not name still
 *  waits. The page shows `file` as it is. */
export function offerDeleted(
  { shown = { needsNoGps: false }, waits }: OpenedSettings,
  file: TourManifest | null,
): OpenedSettings {
  return {
    waits: waits && filled({ ...waits, ...besides(shown, waits) }),
    coverShown: file?.cover,
  };
}

/** The text to store for `own`, the page's part (null: none), and what waits
 *  beside it; undefined for nothing. `file`: the newest file `own` was made
 *  over, null when nobody can say. */
export function settingsText(
  own: TourSettingsRecord | null,
  waits: WaitingSettings | undefined,
  file: TourManifest | null,
): string | undefined {
  const left = waits && filled({ ...waits, ...(own && besides(own, waits)) });
  if (own === null) {
    return left === undefined ? undefined : JSON.stringify({ waits: left });
  }
  const since = file?.saves?.slice(-1);
  return settingsRecordText({ ...own, since, waits: left });
}
