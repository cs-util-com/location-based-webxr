/**
 * Making a killed recording's folder whole before its zip is written: the
 * empty files its unfinished writes left are dropped, and its
 * `session.json` is rebuilt from the folder's own actions, as the live save
 * at Stop would have written it. A zip without `session.json` is refused by
 * the Tour Viewer, so a recording must never be zipped without one.
 *
 * @see repair-session-folder.ts.md
 */

import { SESSION_IMAGES_DIR } from './file-system-utils';
import {
  buildOrphanSessionMetadata,
  recordingStartOf,
  SESSION_METADATA_FILE,
  type RecordingEnvironment,
  type RecordingTagEvidence,
} from './orphan-session-metadata';
import { writeFileOrAbort } from './write-file-or-abort';
import { dropEmptyFile, dropEmptyFiles } from '../utils/drop-empty-file';
import { createLogger } from '../utils/logger';

const log = createLogger('RepairSessionFolder');

const ACTIONS_DIR = 'actions';

/** What the repair needs to know besides the folder. */
export interface SessionRepair {
  /** The folder's name, `recording-<UTC timestamp>[-N]`; the start time of
   *  the rebuilt `session.json` comes from it. */
  readonly sessionName: string;
  readonly environment: RecordingEnvironment;
  readonly chooseTag: (evidence: RecordingTagEvidence) => string;
  /**
   * `'when-missing'` keeps a `session.json` with content: the Recorder's
   * Stop wrote it and it knows more than a rebuild. `'always'` rebuilds it:
   * a Tour Viewer orphan's file is from an earlier save, and the recording
   * went on after it.
   */
  readonly rebuild: 'when-missing' | 'always';
}

/** The tag rule "the tag an earlier save wrote, else `fallback`". */
export function earlierTagOr(
  fallback: string
): (evidence: RecordingTagEvidence) => string {
  return ({ earlierTag }) =>
    typeof earlierTag === 'string' && earlierTag !== '' ? earlierTag : fallback;
}

async function subfolder(
  folder: FileSystemDirectoryHandle,
  name: string
): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await folder.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

async function hasFile(
  folder: FileSystemDirectoryHandle,
  name: string
): Promise<boolean> {
  try {
    await folder.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

async function countFiles(folder: FileSystemDirectoryHandle | null) {
  if (folder === null) return 0;
  let count = 0;
  for await (const handle of folder.values()) {
    if (handle.kind === 'file') count++;
  }
  return count;
}

/**
 * Drop the empty files in `session` (its actions, images and an empty
 * `session.json`), then write `session.json` (see `rebuild`). A folder whose
 * name carries no start time gets no `session.json`. Rejects when the
 * rebuilt file cannot be written; the empty file such a write leaves is
 * dropped first.
 */
export async function repairSessionFolder(
  session: FileSystemDirectoryHandle,
  repair: SessionRepair
): Promise<void> {
  const actions = await subfolder(session, ACTIONS_DIR);
  if (actions !== null) {
    await dropEmptyFiles(actions, (name) => name.endsWith('.json'));
  }
  const images = await subfolder(session, SESSION_IMAGES_DIR);
  if (images !== null) await dropEmptyFiles(images);
  await dropEmptyFiles(session, (name) => name === SESSION_METADATA_FILE);
  if (
    repair.rebuild === 'when-missing' &&
    (await hasFile(session, SESSION_METADATA_FILE))
  ) {
    return;
  }

  const startedAtMs = recordingStartOf(repair.sessionName);
  if (startedAtMs === null) {
    log.warn(`${repair.sessionName} has no start time in its name`);
    return;
  }
  const record = await buildOrphanSessionMetadata(
    session,
    startedAtMs,
    repair.environment,
    repair.chooseTag,
    await countFiles(images)
  );
  const handle = await session.getFileHandle(SESSION_METADATA_FILE, {
    create: true,
  });
  try {
    await writeFileOrAbort(handle, JSON.stringify(record, null, 2));
  } catch (err) {
    await dropEmptyFile(session, SESSION_METADATA_FILE);
    throw err;
  }
  log.info(`Rebuilt session.json of ${repair.sessionName}`);
}
