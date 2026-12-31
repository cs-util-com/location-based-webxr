/**
 * Saves a run as one file, and says whether that file is known to be there.
 *
 * @see save-run.ts.md
 */

import {
  downloadBlob,
  ZIP_FILE_TYPE,
} from "gps-plus-slam-app-framework/storage";

import type { RunLog } from "../splat-trainer/run-log.js";
import { packageFileName } from "../splat-trainer/save-package.js";
import type { LiveRun } from "./live-run.js";

/** False: the person closed the browser's dialog. `unproven`: the file they
 *  chose could not be written, and a download was started in its place. */
export type SaveOutcome = boolean | "unproven";

/** Rejects where there is nothing to save, or the browser refuses. */
export async function saveRun(
  run: Pick<LiveRun, "pack" | "name" | "saved">,
  log: Pick<RunLog, "line">,
  download: typeof downloadBlob = downloadBlob,
): Promise<SaveOutcome> {
  const zip = await run.pack();
  if (zip === null) throw new Error("nothing to save");
  let failed = false;
  const done = await download(
    zip,
    packageFileName(run.name()),
    ZIP_FILE_TYPE,
    () => {
      failed = true;
    },
  );
  if (!done) return false;
  log.line(`saved ${(zip.size / 1e6).toFixed(1)} MB`);
  if (failed) {
    // It went to the downloads, where it can fail unseen: what is stored
    // stays.
    log.line("the chosen file could not be written");
    return "unproven";
  }
  run.saved();
  return true;
}
