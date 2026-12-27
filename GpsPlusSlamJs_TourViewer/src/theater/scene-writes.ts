/**
 * How a scene writes: a file that is written again and again keeps the
 * newest text, and a write that fails is told and logged once, and again
 * when all that had failed is on the disk.
 *
 * Sidecar: `scene-writes.ts.md`.
 */

import type { SceneFiles } from "./scene-files";
import type { TheaterLog } from "./theater-log";

interface NewestFile {
  /** Resolves when this text or a newer one is written. */
  save(text: string): Promise<void>;
  /** The same for the last text that was given. */
  flush(): Promise<void>;
}

/** Writes one at a time, the newest text each time: an older one never lands
 *  over a newer one, however long its write takes. */
export function newestFile(write: (text: string) => Promise<void>): NewestFile {
  let newest = "";
  let asked = 0;
  let written = 0;
  let last: Promise<void> = Promise.resolve();
  const flush = (): Promise<void> => {
    const mine = asked;
    const turn = last.then(async () => {
      if (written >= mine) return;
      const generation = asked;
      await write(newest);
      written = generation;
    });
    last = turn.catch(() => undefined);
    return turn;
  };
  return {
    save(text) {
      newest = text;
      asked += 1;
      return flush();
    },
    flush,
  };
}

interface WatchedWrites {
  /** One whole file. Rejects with an `Error` when it fails. */
  write(path: string, data: string | Blob): Promise<void>;
  /** Nobody will write the file `path`, or those in the folder, again. */
  forget(path: string): void;
}

/** `onTrouble` hears the first failure, and `null` when nothing that failed
 *  is missing any more. Only the first failure of a file is logged: a full
 *  disk refuses it every second. */
export function watchWrites(
  files: Pick<SceneFiles, "write">,
  log: Pick<TheaterLog, "add">,
  onTrouble: (trouble: Error | null) => void,
): WatchedWrites {
  const failing = new Set<string>();

  function forget(path: string): void {
    const hadTrouble = failing.size > 0;
    for (const failed of failing) {
      if (failed === path || failed.startsWith(`${path}/`)) {
        failing.delete(failed);
      }
    }
    if (!hadTrouble || failing.size > 0) return;
    log.add("writes work again", {});
    onTrouble(null);
  }

  return {
    async write(path, data) {
      try {
        await files.write(path, data);
      } catch (thrown) {
        const e = thrown instanceof Error ? thrown : new Error(String(thrown));
        const isFirst = failing.size === 0;
        if (!failing.has(path)) {
          const { name, message } = e;
          log.add("write failed", { file: path, name, message });
        }
        failing.add(path);
        if (isFirst) onTrouble(e);
        throw e;
      }
      forget(path);
    },
    forget,
  };
}
