/**
 * The key a tour opened from a FILE is known by - what a link is for a
 * hosted tour: the draft store's namespace, the open tour's
 * `archive.url`, the comparison key of a scanned code (tour kit plan K0).
 *
 * A file has no URL, and its name, size and modification time are poor
 * stand-ins: the same tour downloaded twice gets a new modification time
 * (and on a phone often a new name, "tour (1).zip"), which would orphan
 * the creator's draft. So the key is a fingerprint of the CONTENT, taken
 * from what the zip's central directory already says about every entry -
 * its name, unpacked size and CRC-32 - sorted and hashed with SHA-256.
 * The compressed size is left out on purpose: the same files re-zipped at
 * another compression level are the same tour.
 * Reading it costs nothing extra (the directory is read to open the tour
 * anyway) and hashing it costs a few milliseconds even for thousands of
 * entries; hashing the whole file would mean holding a 200 MB recording
 * in memory on a phone.
 *
 * STABLE ACROSS A FINISH (K0 milestone review R7): the key leaves out the
 * files the tour kit itself writes - `tour.json`, the `qr/<id>.json` level
 * files and the `content/` media - so the recording a tour is built on
 * names it, and a Finish (or the next one) keeps the creator's draft
 * attached. The photo positions calculated after a recording
 * (`photo-positions/`) are left out for the same reason: they are added to
 * the zip later. Names are taken relative to a folder every entry shares, so a
 * re-zip that adds or drops a wrapping folder keeps the key too; the
 * metadata a macOS re-zip adds (`__MACOSX/`, `._` files) is left out
 * first, so a Finder re-zip of the folder keeps it as well. A
 * hand-built tour has nothing but those files; its key falls back to every
 * entry, and a Finish then changes it.
 *
 * A tour WITH `manifest.json` (tour kit plan K1) carries an identity of its
 * own, its series id - the same for every version, every Finish, every
 * re-zip - and is keyed by it instead (`tourSeriesFileKey`); this content
 * key is the fallback for every other tour.
 *
 * A tour WITHOUT `manifest.json` may carry an id of its own in
 * `tour.json` (`tourId`, debug-captures plan Q-I): minted once by the tour
 * document when a file without one opens (`newTourId`), written by every
 * save, so it is keyed by that id (`tourIdFileKey`) from its first save
 * on - a tour of the tour kit's files alone, whose content key every save
 * changed, keeps its draft. A file without one keeps its content key; the
 * save that writes the id moves the draft to the id's key once.
 */

import { PHOTO_POSITIONS_DIR } from "gps-plus-slam-app-framework/storage/file-system-utils";
import { isMacOsMetadataName } from "gps-plus-slam-app-framework/storage/zip-reader";
import { sha256Hex } from "gps-plus-slam-app-framework/utils/sha256-hex";

/** The fields of a zip entry the key reads (zip.js `Entry` has them). */
export interface TourFileKeyEntry {
  readonly filename: string;
  readonly directory?: boolean;
  readonly uncompressedSize: number;
  readonly crc32?: number;
}

/** Every file-opened tour's key starts with this; a link never does. */
const TOUR_FILE_KEY_PREFIX = "local-file:";

/** What a creator's Finish writes or removes, relative to the archive's
 *  wrapping folder: the manifest, the level files, the placed media - and
 *  the signed list with its signature, which a Finish drops (K1). */
const AUTHORED_ENTRY =
  /^(?:tour\.json|manifest\.json|manifest\.sig\.json|qr\/[^/]+\.json|content\/[^/]+)$/;

/** Photo positions calculated after the recording. They are added to a zip
 *  that was perhaps opened before, and change none of its content. */
const ADDED_LATER_ENTRY = new RegExp(`^${PHOTO_POSITIONS_DIR}/`);

/** The key of a file-opened tour that carries `manifest.json`: its series
 *  id (tour kit plan K1, the K0 review's R7 follow-up). */
export function tourSeriesFileKey(seriesId: string): string {
  return `${TOUR_FILE_KEY_PREFIX}series:${seriesId}`;
}

/** The key of a file-opened tour whose `tour.json` carries its own id
 *  (debug-captures plan, Q-I) and no `manifest.json` names a series. */
export function tourIdFileKey(tourId: string): string {
  return `${TOUR_FILE_KEY_PREFIX}tour:${tourId}`;
}

/** A new tour id: 128 random bits as 32 hex digits - within the manifest's
 *  id rule, and as unlikely to repeat as a content key. */
export function newTourId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True for a key made by {@link tourFileKey}, {@link tourSeriesFileKey} or
 *  {@link tourIdFileKey}. */
export function isTourFileKey(key: string): boolean {
  return typeof key === "string" && key.startsWith(TOUR_FILE_KEY_PREFIX);
}

/** True for a bare content key ({@link tourFileKey}): a file known by
 *  neither a series nor a tour id. Such a key names the RECORDING, not the
 *  tour (the tour kit's files are left out of it), so two tours on one
 *  recording share it - nothing may be deleted by it (B2a review 4). */
export function isTourContentKey(key: string): boolean {
  return (
    isTourFileKey(key) &&
    !key.startsWith(`${TOUR_FILE_KEY_PREFIX}series:`) &&
    !key.startsWith(`${TOUR_FILE_KEY_PREFIX}tour:`)
  );
}

/** The folder every name sits in (`"mytour/"`), or `""` when they do not
 *  all share one - the shape a "compress this folder" re-zip produces. */
function sharedFolder(names: readonly string[]): string {
  const first = names[0];
  const slash = first?.indexOf("/") ?? -1;
  if (first === undefined || slash <= 0) return "";
  const folder = first.slice(0, slash + 1);
  return names.every((n) => n.startsWith(folder) && n.length > folder.length)
    ? folder
    : "";
}

/**
 * `local-file:<32 hex digits>` - the first 128 bits of the SHA-256 of the
 * sorted entry list: one line per file, `name NUL size NUL CRC-32`, names
 * relative to a shared wrapping folder, the tour kit's own files and the
 * photo positions left out whenever anything else remains. macOS metadata entries are left out
 * before the shared folder is found. Directory entries are left out (re-zipping
 * a folder may or may not add them), and a name listed twice counts once,
 * as its last occurrence (what readers and the rebuild resolve). Rejects
 * when WebCrypto is unavailable (an insecure origin), which the caller
 * reports like any failed open.
 */
export async function tourFileKey(
  entries: readonly TourFileKeyEntry[],
): Promise<string> {
  const files = entries.filter(
    (e) => e.directory !== true && !isMacOsMetadataName(e.filename),
  );
  const folder = sharedFolder(files.map((e) => e.filename));
  const byName = new Map(
    files.map((e) => [e.filename.slice(folder.length), e] as const),
  );
  const all = [...byName];
  const base = all.filter(
    ([name]) => !AUTHORED_ENTRY.test(name) && !ADDED_LATER_ENTRY.test(name),
  );
  const lines = (base.length > 0 ? base : all)
    .map(
      ([name, e]) =>
        `${name}\u0000${String(e.uncompressedSize)}\u0000${String(e.crc32 ?? "")}`,
    )
    .sort();
  // The framework's one SHA-256 (K1 milestone review R14).
  const hex = await sha256Hex(new TextEncoder().encode(lines.join("\n")));
  return `${TOUR_FILE_KEY_PREFIX}${hex.slice(0, 32)}`;
}
