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

/**
 * {@link dropEmptyFile} for every file directly in `folder` whose name
 * `consider` accepts (all by default): the empty files a killed page's
 * unclosed writes left, which nothing will fill. Never rejects; a folder
 * that cannot be listed is logged and left as it is.
 */
export async function dropEmptyFiles(
  folder: FileSystemDirectoryHandle,
  consider: (name: string) => boolean = () => true
): Promise<void> {
  // Names first, then the removals: removing while iterating a directory
  // is not defined to visit every entry.
  const names: string[] = [];
  try {
    for await (const [name, handle] of folder.entries()) {
      if (handle.kind === 'file' && consider(name)) names.push(name);
    }
  } catch (err) {
    log.warn('Could not list a folder for empty files:', err);
    return;
  }
  for (const name of names) await dropEmptyFile(folder, name);
}
