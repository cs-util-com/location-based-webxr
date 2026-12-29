/**
 * The authoring draft: what survives a crash, and the rules about when it
 * is offered, when it is spent, and what restoring it actually adds.
 *
 * WHY A DRAFT EXISTS (second testing session, F13). Everything a creator
 * measures and places lives in page memory until they tap Finish. An AR
 * session on a phone can be killed by the OS at any moment - a call, a
 * memory reclaim, an accidental back gesture - and today that loses the
 * whole walk.
 *
 * WHY THE DRAFT IS "SINCE THE HOSTED ZIP", NOT "SINCE THE LAST FINISH".
 * This is the rule the milestone's cold review turned on, so it is worth
 * stating plainly. Finishing is not terminal: it merges the placed objects
 * into the in-memory manifest, empties the list, and leaves that batch
 * alive only inside the save handle's newest bytes (`ctx.saves`) - a Blob
 * that dies with the page. A
 * draft reset by each finish would therefore hold only the objects placed
 * AFTER the last download, while the finish itself would rebuild from the
 * hosted zip, which never had the earlier ones. The creator would end up
 * with two downloads, each missing the other's content, and nothing on
 * screen would say so. So the draft accumulates until the hosted zip is
 * seen to contain it.
 *
 * Everything here is pure: the OPFS mechanics live in the framework's
 * store, and this file is the part that can be wrong in ways a reader
 * cannot see.
 */

import {
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";

import { asStored } from "./tour-content.js";

/**
 * What one draft holds.
 *
 * `sizeM` is in here because a crash loses it too: `creator-setup.ts`
 * rewrites the printed-size field from the framework default on every
 * load, so a creator who printed at 20 cm and crashed would re-enter AR
 * solving against 16 cm - silently, because the restored level's own copy
 * of the size still looks right.
 */
export interface AuthoringDraft {
  /** The creator-facing tour URL this draft belongs to. */
  tourUrl: string;
  /** The printed side length in metres, as it was when the code was
   *  measured. */
  sizeM: number;
  /** The measured level, or null when the creator placed content before
   *  measuring (possible: the mint gate blocks the FINISH, not placement
   *  in general). */
  level: { id: string; json: string } | null;
  /** Every code the draft keeps, `level` among them. */
  levels: readonly { id: string; json: string }[];
  /** The objects placed or changed on this device (an edit or a move of
   *  a hosted object keeps its id), not yet seen in the hosted zip. */
  objects: readonly TourObject[];
  /** The ids deleted on this device (tombstones, authoring plan
   *  2026-09-28-0953 §3.4): pending while the hosted zip still carries
   *  them. */
  deleted: readonly string[];
}

/**
 * The storage key for a tour.
 *
 * The CREATOR-FACING url, never `session.archive.url`: that one is
 * normalised, and for a Drive-hosted tour it becomes the proxy route -
 * which is a RELATIVE path on a deployment and an absolute one on a dev
 * host, so the same tour would key differently between them. This is the
 * same string `wizardStepKey` keys by, deliberately: one tour, one
 * identity, wherever the page is served from.
 */
export function draftKeyForTour(tourUrl: string): string {
  return tourUrl.trim();
}

/**
 * The draft's objects that the hosted manifest does not already carry.
 *
 * This is the whole state machine in one function. It answers both
 * questions the draft has:
 *
 * - **What does restoring add?** Exactly these. Never an object the zip
 *   already contains, because `serializeTourManifest` rejects duplicate
 *   ids - so appending one would make every future finish throw, forever,
 *   with no way out inside the app.
 * - **Is the draft spent?** When this is empty. That is the only staleness
 *   this design can honestly act on: proof that the content reached the
 *   file the world sees.
 */
export function draftObjectsNotYetHosted(
  draft: AuthoringDraft,
  manifest: TourManifest | null,
): readonly TourObject[] {
  // CONTENT, not ids (authoring plan 2026-09-28-0953 §3.4, cold review
  // #8): an edit or a move of a hosted object keeps its id, so "the zip has
  // this id" said the edit was already published - the restore dropped it
  // and the spent rule deleted the draft that held it.
  const hosted = hostedObjects(manifest);
  return draft.objects.filter((o) => !hosted.holds(o));
}

/** The hosted file's pins and photos, as a draft and a save compare
 *  against them. */
export interface HostedObjects {
  /** The world view of the file's pins and photos, in station order. */
  readonly objects: readonly TourObject[];
  /** The hosted version of `id` as a content key, or undefined. */
  key(id: string): string | undefined;
  /**
   * Whether the file stores `object` as it is: the same content, or the
   * same once stored in its station. A placement and its saved copy
   * differ by the micrometres of the round trip through the station's
   * frame (tour editor plan W3; `tour-content.ts` `asStored`), and must
   * still compare equal - else a saved placement read as unsaved forever.
   * An object naming ANOTHER station of the file is never held, however
   * close it stands: that is a re-assignment. A station the file does not
   * have is no move (the writer keeps such an object where it is).
   */
  holds(object: TourObject): boolean;
}

/** Whether two folder paths (`TourObject.folder`, absent for none) are
 *  the same. */
function sameFolders(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

/** The hosted file's pins and photos; none without a file. */
export function hostedObjects(manifest: TourManifest | null): HostedObjects {
  const objects = manifest === null ? [] : tourObjects(manifest);
  const byId = new Map(objects.map((o) => [o.id, o]));
  const keys = new Map(objects.map((o) => [o.id, objectContentKey(o)]));
  const stations = new Map((manifest?.stations ?? []).map((s) => [s.id, s]));
  return {
    objects,
    key: (id) => keys.get(id),
    holds(object) {
      const key = keys.get(object.id);
      if (key === undefined) return false;
      if (key === objectContentKey(object)) return true;
      const home = byId.get(object.id)?.station;
      // Another folder is another place in the file's structure, though
      // the item stands still: the file does not hold it as it is. Asked
      // before the round trip, which knows only the file's folders and
      // would drop one the file lacks.
      if (!sameFolders(object.folder, byId.get(object.id)?.folder)) {
        return false;
      }
      // Compared BEFORE the round trip, which writes the hosted station
      // into the object and would hide a re-assignment.
      // Only to a station the file has, as the writer reads it
      // (`withTourContent`): a station it does not have is no move.
      if (
        object.station !== undefined &&
        object.station !== home &&
        stations.has(object.station)
      ) {
        return false;
      }
      const station = home === undefined ? undefined : stations.get(home);
      return (
        station !== undefined &&
        key === objectContentKey(asStored(object, station))
      );
    },
  };
}

/** The draft's deletions the hosted zip still carries: not yet published.
 *  Offered also when the hosted object was edited elsewhere since: a
 *  restore then deletes that newer edit. */
export function draftDeletionsNotYetHosted(
  draft: AuthoringDraft,
  manifest: TourManifest | null,
): readonly string[] {
  const hosted = hostedObjects(manifest);
  return draft.deleted.filter((id) => hosted.key(id) !== undefined);
}

/**
 * An object's content as one comparable string: its JSON with every
 * object's keys sorted. A record read back from disk and one minted in
 * memory carry their fields in different orders, and they are the same
 * object.
 */
export function objectContentKey(object: TourObject): string {
  return JSON.stringify(object, (_key, value: unknown) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : value,
  );
}

/**
 * A draft has done its job and may be DELETED.
 *
 * Two conditions, and the second is the whole reason this is not just "no
 * objects left". A creator's most expensive act is measuring: walking to
 * the poster, holding the phone until the pose is stable and GPS has
 * aligned. If they mint and the tab dies before the first pin, the draft
 * holds a level and no objects - and judging that by objects alone would
 * delete the measurement and send them back to the wall. Not offering and
 * DELETING are different actions, and only the second is destructive.
 *
 * @param hostedLevelJson what the hosted zip currently stores for this
 *   draft's level id, or null when it stores nothing for it. It is the
 *   CONTENT and not the id, because a level's id is a hash of the printed
 *   TEXT: re-measuring the same poster produces a new measurement under
 *   the same id, so "the zip has a level with this id" is not evidence
 *   that it has THIS measurement.
 * @param visitCount the AR visits' logs the draft holds (`visit-log.ts`,
 *   M3b). The zip never carries them, so a draft holding one is never
 *   spent: a visit that only re-scanned a hosted code leaves nothing else,
 *   and deleting it lost the summary's only evidence for that code
 *   (M3a/M3b review #5). Only the author's discard drops visits.
 */
export function draftIsSpent(
  draft: AuthoringDraft,
  manifest: TourManifest | null,
  hostedLevelJson: HostedLevelText = () => null,
  visitCount = 0,
): boolean {
  if (visitCount > 0) return false;
  if (draftObjectsNotYetHosted(draft, manifest).length > 0) return false;
  // A deletion the zip has not seen is work too: dropping the draft would
  // bring the deleted object back on the next Finish.
  if (draftDeletionsNotYetHosted(draft, manifest).length > 0) return false;
  return !draftHasUnhostedLevel(draft, hostedLevelJson);
}

/** What the hosted zip stores for a level; null where it stores nothing. */
export type HostedLevelText = (levelId: string) => string | null;

/** Whether a draft holds a measurement the hosted zip does not have - any
 *  of its codes (M4c-1). */
export function draftHasUnhostedLevel(
  draft: AuthoringDraft,
  hostedLevelJson: HostedLevelText,
): boolean {
  return draft.levels.some((level) => level.json !== hostedLevelJson(level.id));
}

/**
 * The objects the Finish writes (authoring plan 2026-09-28-0953 §3.4):
 * `existing` (the manifest) with each `changes` record REPLACING the one
 * with its id, the rest of `changes` appended in order, and every id in
 * `deleted` filtered out.
 *
 * Replace, not append-and-skip: the finish used to skip ids the manifest
 * carried, which dropped every edit or move of a hosted object silently.
 * No id is ever written twice - `serializeTourManifest` rejects duplicates,
 * so one would make every later finish throw with no way out inside the
 * app - and a deleted id never comes back, whatever `changes` holds.
 */
export function applyObjectChanges(
  existing: readonly TourObject[],
  changes: readonly TourObject[],
  deleted: readonly string[],
): TourObject[] {
  const gone = new Set(deleted);
  const latest = new Map<string, TourObject>();
  for (const change of changes) latest.set(change.id, change);
  const out: TourObject[] = [];
  const written = new Set<string>();
  for (const object of [...existing, ...latest.values()]) {
    if (gone.has(object.id) || written.has(object.id)) continue;
    written.add(object.id);
    out.push(latest.get(object.id) ?? object);
  }
  return out;
}

/** Counts of work other than new placements (an edit or a move of an
 *  object the zip carries, a deletion, and an AR visit's log - which goes
 *  to the summary, never into the zip). */
interface OtherWork {
  readonly changed?: number;
  readonly deleted?: number;
  readonly visits?: number;
  /** Files chosen here that no item of the draft uses. */
  readonly files?: number;
}

function counted(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** "a", "a and b", "a, b and c". */
function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;
}

/** The named parts of a draft's work, and how many things they are. */
function workParts(
  count: number,
  placed: readonly [one: string, many: string],
  other: OtherWork,
): { parts: string[]; total: number } {
  const changed = other.changed ?? 0;
  const deleted = other.deleted ?? 0;
  const parts: string[] = [];
  if (count > 0) parts.push(counted(count, ...placed));
  if (changed > 0) parts.push(counted(changed, "change", "changes"));
  if (deleted > 0) parts.push(counted(deleted, "deletion", "deletions"));
  return { parts, total: count + changed + deleted };
}

/**
 * What the setup panel says when a draft is found. Plain words: the
 * creator is being asked to decide about work they may not remember.
 *
 * `hasLevel` matters because a measurement alone is a real offer - the
 * expensive part of the walk - and "0 things you placed" would read as an
 * offer of nothing. Changes and deletions are named apart from new
 * placements: "Add it back?" over a bare count would read as bringing a
 * deleted object back.
 */
export function restoreOfferText(
  count: number,
  hasLevel = false,
  other: OtherWork = {},
): string {
  const { parts, total } = workParts(
    count,
    ["thing you placed", "things you placed"],
    other,
  );
  const visits = other.visits ?? 0;
  if (visits > 0) {
    parts.push(
      counted(
        visits,
        "AR visit for the summary map",
        "AR visits for the summary map",
      ),
    );
  }
  const files = other.files ?? 0;
  if (files > 0) {
    parts.push(counted(files, "file you chose", "files you chose"));
  }
  const all = total + visits + files;
  if (all === 0) {
    return "Unsaved work from this tour is still on this device: the code's measured position. Add it back?";
  }
  if (hasLevel) parts.push("the code's measured position");
  return `Unsaved work from this tour is still on this device: ${listed(parts)}. ${all === 1 ? "Add it back?" : "Add them back?"}`;
}

/** What it says once the creator has taken it back. */
export function restoredText(
  count: number,
  hasLevel = false,
  other: OtherWork = {},
): string {
  const { parts, total } = workParts(
    count,
    ["placed object", "placed objects"],
    other,
  );
  const visits = other.visits ?? 0;
  const visitWords = counted(visits, "AR visit", "AR visits");
  const files = other.files ?? 0;
  const measured = hasLevel
    ? " The code's measured position came back too, so Finish is ready without walking to the poster again."
    : "";
  // A file without an item goes into no zip: it waits in the list.
  const filesBack =
    files > 0
      ? ` ${counted(files, "file you chose is", "files you chose are")} in your tour again - place ${files === 1 ? "it" : "them"} with Add.`
      : "";
  if (total === 0 && visits === 0 && files > 0) {
    return `${filesBack.trimStart()}${measured}`;
  }
  if (total === 0 && visits === 0) {
    // Live work on every id outranked the draft: nothing came back, and
    // no code unless one did.
    return hasLevel
      ? `The code's measured position was restored - Finish is ready without walking to the poster again.`
      : "Nothing was restored - the changes made here are newer than the saved draft.";
  }
  // Visits go to the summary, never into the zip: said apart.
  if (total === 0) {
    return `${visitWords} restored - the summary after the next Finish shows ${visits === 1 ? "it" : "them"}.${filesBack}${measured}`;
  }
  const alsoVisits =
    visits > 0 ? ` ${visitWords} came back for the summary too.` : "";
  return `${listed(parts)} restored - ${total === 1 ? "it goes" : "they go"} into the zip on the next Finish.${filesBack}${alsoVisits}${measured}`;
}

/**
 * `manifest` as a reader of the written file sees it (the E2p third
 * review #5): the parser normalises some fields (a heading into
 * [0, 360)), and every base comparison is between parsed versions. The
 * manifest itself when the round trip fails - a key that may not match
 * only offers too much. The phone's `creator-draft.ts` and the desktop
 * editor's `editor/editor-draft.ts` key their written versions by it.
 */
export function manifestAsRead(manifest: TourManifest): TourManifest {
  try {
    return parseTourManifest(JSON.parse(serializeTourManifest(manifest)));
  } catch {
    return manifest;
  }
}
