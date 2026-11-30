import { createLogger } from './logger';

const log = createLogger('DropEmptyFile');

/**
 * Remove `name` from `folder` when it is EMPTY: what a write refused after
 * its file was created leaves behind (a full disk refuses the bytes, not the
 * create). An earlier complete file is kept, since an aborted write leaves
 * the old content. Best effort: it runs on an error path, so it never throws
 * and never masks the write error the caller is about to report; a failure
 * is logged, so an empty file left behind can be explained.
 */
export async function dropEmptyFile(
  folder: FileSystemDirectoryHandle,
  name: string
): Promise<void> {
  try {
    const file = await (await folder.getFileHandle(name)).getFile();
    if (file.size === 0) await folder.removeEntry(name);
  } catch (err) {
    // Absent (the create itself failed), unreadable or not removable:
    // nothing more can be done here than say so.
    log.warn(`Could not drop the empty file ${name}:`, err);
  }
}
