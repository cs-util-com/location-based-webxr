/**
 * The device store of the recorded scenes: files in folders, one complete
 * write each. The seam between what a scene keeps (`scene-store.ts`) and the
 * browser's private file system.
 *
 * Sidecar: `scene-files.ts.md`.
 */

import {
  writeFileOrAbort,
  type WritableFileData,
} from "gps-plus-slam-app-framework/storage/write-file-or-abort";

/** Paths are names joined by `/`; the empty path is the root. */
export interface SceneFiles {
  /** What `folder` holds; nothing when it is not there. */
  list(folder: string): Promise<{
    readonly folders: readonly string[];
    readonly files: readonly string[];
  }>;
  /** `null`: there is no such file. */
  read(path: string): Promise<Blob | null>;
  /** The whole file or, when it fails, nothing of it. Makes its folders. */
  write(path: string, data: WritableFileData): Promise<void>;
  /** A file, or a folder with everything in it; none is fine. */
  remove(path: string): Promise<void>;
}

const isMissing = (e: unknown): boolean =>
  e instanceof DOMException &&
  (e.name === "NotFoundError" || e.name === "TypeMismatchError");

/** What `look` finds, or `none` when a name on the way is not there. */
async function orNone<T>(look: () => Promise<T>, none: T): Promise<T> {
  try {
    return await look();
  } catch (e) {
    if (isMissing(e)) return none;
    throw e;
  }
}

export function sceneFilesIn(root: FileSystemDirectoryHandle): SceneFiles {
  const folderAt = async (
    names: readonly string[],
    create: boolean,
  ): Promise<FileSystemDirectoryHandle> => {
    let folder = root;
    for (const name of names) {
      folder = await folder.getDirectoryHandle(name, { create });
    }
    return folder;
  };
  /** The folder a path lies in, and the name it has there. */
  const split = (path: string): readonly [string[], string] => {
    const names = path.split("/").filter((name) => name !== "");
    return [names.slice(0, -1), names.at(-1) ?? ""];
  };
  return {
    list: (path) =>
      orNone(
        async () => {
          const folders: string[] = [];
          const files: string[] = [];
          const [above, name] = split(path);
          const names = name === "" ? above : [...above, name];
          for await (const entry of (await folderAt(names, false)).values()) {
            (entry.kind === "directory" ? folders : files).push(entry.name);
          }
          return { folders, files };
        },
        { folders: [], files: [] },
      ),
    read: (path) =>
      orNone<Blob | null>(async () => {
        const [above, name] = split(path);
        const folder = await folderAt(above, false);
        return (await folder.getFileHandle(name)).getFile();
      }, null),
    async write(path, data) {
      const [above, name] = split(path);
      const folder = await folderAt(above, true);
      await writeFileOrAbort(
        await folder.getFileHandle(name, { create: true }),
        data,
      );
    },
    remove: (path) =>
      orNone(async () => {
        const [above, name] = split(path);
        const folder = await folderAt(above, false);
        await folder.removeEntry(name, { recursive: true });
      }, undefined),
  };
}

/** The folder of all scenes in the browser's private file system. */
const ROOT = "theater";

/**
 * The files of this device. Throws an `Error` with words to show when the
 * browser gives the page no private file system.
 */
export async function deviceSceneFiles(
  storage: Partial<Pick<StorageManager, "getDirectory">> | undefined,
): Promise<SceneFiles> {
  try {
    const root = await storage?.getDirectory?.();
    if (root === undefined) throw new Error("no private file system");
    return sceneFilesIn(await root.getDirectoryHandle(ROOT, { create: true }));
  } catch (cause) {
    throw new Error(
      "This browser cannot keep recordings for this page. Open it in a current Chrome, not in a private window.",
      { cause },
    );
  }
}
