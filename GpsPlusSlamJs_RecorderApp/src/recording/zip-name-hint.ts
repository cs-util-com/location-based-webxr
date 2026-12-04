/**
 * Approximate zip filename hint for an unmatched recording whose real zip
 * name is not stored. Derived from the session folder's UTC start time and
 * `generateSessionFilename`: the save dialog picks the filename before Start
 * (often minutes earlier), in UTC, and lets the user rename it.
 *
 * @see zip-name-hint.ts.md
 */

import { recordingStartOf } from 'gps-plus-slam-app-framework/storage/orphan-session-metadata';
import { generateSessionFilename } from '../storage/external-file-storage';

/** Window before recording Start covered by the hint: 15 minutes covers
 *  normal setup time between opening the save dialog and pressing Start. */
export const ZIP_NAME_HINT_WINDOW_MS = 15 * 60_000;

/** Short explanation shown under a hinted zip name. */
export const ZIP_NAME_HINT_REASON =
  'Zip names use UTC, are set when the save dialog opens on the setup screen (often minutes before Start), and can be renamed there.';

/** The `YYYY-MM-DD_HH-` prefix of `generateSessionFilename` at `ms` UTC. */
function utcHourPrefix(ms: number): string {
  return generateSessionFilename(new Date(ms)).replace(
    /\d{2}-\d{2}utc\.zip$/,
    ''
  );
}

/**
 * Hint built from the session folder's UTC start time covering
 * `[start - ZIP_NAME_HINT_WINDOW_MS, start]`, or null when the folder name
 * carries no valid start time.
 */
export function zipNameHintForSession(sessionName: string): string | null {
  const start = recordingStartOf(sessionName);
  if (start === null) return null;
  const early = utcHourPrefix(start - ZIP_NAME_HINT_WINDOW_MS);
  const atStart = utcHourPrefix(start);
  return early === atStart
    ? `probably named ${atStart}…utc.zip`
    : `probably named ${early}… or ${atStart}…utc.zip`;
}
