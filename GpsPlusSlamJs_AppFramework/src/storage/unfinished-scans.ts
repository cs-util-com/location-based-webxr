/**
 * Whether the recorder still has a scan for a splat that never became a zip,
 * for the page that makes splats: it can only point there. Reads the
 * recorder's list of such recordings and changes nothing.
 *
 * @see unfinished-scans.ts.md
 */

import { heldFolderLocks } from './folder-locks.js';
import type { ScanHandoverNavigator } from './scan-handover.js';

/** The scenario the recorder keeps every scan for a splat under. */
export const SPLAT_SCAN_SCENARIO = 'Splat scans';

/** The recorder's folder, its list in it, and the locks of the recordings that
 *  a page works on. */
const FOLDER = 'gps-plus-slam';
const LIST = 'pending-exports.json';
const LOCKS = `${FOLDER}/scenarios/${SPLAT_SCAN_SCENARIO}/`;

/** The names of the scans on the list that are not on their way out. */
function listed(text: string): string[] {
  const data = JSON.parse(text) as { entries?: unknown } | null;
  const entries: unknown[] = Array.isArray(data?.entries) ? data.entries : [];
  return entries.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { scenarioName, sessionName, released } = entry as Record<
      string,
      unknown
    >;
    return scenarioName === SPLAT_SCAN_SCENARIO &&
      typeof sessionName === 'string' &&
      released !== true
      ? [sessionName]
      : [];
  });
}

/** True for a scan that no page works on. Never rejects; false where the list
 *  is not there or cannot be read. */
export async function hasUnfinishedScan(
  nav: ScanHandoverNavigator
): Promise<boolean> {
  try {
    const root = await nav.storage?.getDirectory?.();
    const folder = await root?.getDirectoryHandle(FOLDER);
    const file = await (await folder?.getFileHandle(LIST))?.getFile();
    if (file === undefined) return false;
    const names = listed(await file.text());
    if (names.length === 0) return false;
    const held = await heldFolderLocks(nav.locks, LOCKS);
    return names.some((name) => !held.has(name));
  } catch {
    return false;
  }
}
