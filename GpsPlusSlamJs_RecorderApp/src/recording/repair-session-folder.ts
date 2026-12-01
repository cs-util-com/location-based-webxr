/**
 * Making a killed recording's folder whole before its zip is written: the
 * empty files its unfinished writes left are dropped, and a missing
 * `session.json` is rebuilt from the folder's own actions, as the live save
 * at Stop would have written it. A zip without `session.json` is refused by
 * the Tour Viewer, so a completion must never zip a folder without one.
 *
 * @see repair-session-folder.ts.md
 */

import { SESSION_IMAGES_DIR } from 'gps-plus-slam-app-framework/storage/file-system-utils';
import {
  buildOrphanSessionMetadata,
  recordingStartOf,
  SESSION_METADATA_FILE,
  type RecordingEnvironment,
} from 'gps-plus-slam-app-framework/storage/orphan-session-metadata';
import { writeFileOrAbort } from 'gps-plus-slam-app-framework/storage/write-file-or-abort';
import {
  dropEmptyFile,
  dropEmptyFiles,
} from 'gps-plus-slam-app-framework/utils/drop-empty-file';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { SessionFolderRef } from '../storage/session-folders';

const log = createLogger('RepairSessionFolder');

const ACTIONS_DIR = 'actions';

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
 * `session.json`), then write `session.json` when it is missing. The tag is
 * the one an earlier save wrote, else the recording's scenario. A folder
 * whose name carries no start time keeps no `session.json` (the release
 * then refuses it). Rejects when the rebuilt file cannot be written; the
 * empty file such a write leaves is dropped first.
 */
export async function repairSessionFolder(
  session: FileSystemDirectoryHandle,
  ref: SessionFolderRef,
  environment: RecordingEnvironment
): Promise<void> {
  const actions = await subfolder(session, ACTIONS_DIR);
  if (actions !== null) {
    await dropEmptyFiles(actions, (name) => name.endsWith('.json'));
  }
  const images = await subfolder(session, SESSION_IMAGES_DIR);
  if (images !== null) await dropEmptyFiles(images);
  await dropEmptyFiles(session, (name) => name === SESSION_METADATA_FILE);
  if (await hasFile(session, SESSION_METADATA_FILE)) return;

  const startedAtMs = recordingStartOf(ref.sessionName);
  if (startedAtMs === null) {
    log.warn(
      `${ref.sessionName} has no session.json and no start time in its name`
    );
    return;
  }
  const record = await buildOrphanSessionMetadata(
    session,
    startedAtMs,
    environment,
    (evidence) =>
      typeof evidence.earlierTag === 'string' && evidence.earlierTag !== ''
        ? evidence.earlierTag
        : ref.scenarioName,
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
  log.info(`Rebuilt session.json of ${ref.sessionName}`);
}
