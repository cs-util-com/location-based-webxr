import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it } from "vitest";

import { readSplatInputs } from "../splat-trainer/recording-reader.js";
import { keptBed } from "../test-support/kept-run-bed.js";
import { idle, LIVE_DIR } from "../test-support/live-run-bed.js";
import { visit } from "../test-support/live-visit-bed.js";
import { sampleRecordingBytes } from "../test-support/sample-recording.js";
import { withZipBlobDirectory } from "../zip-blob.js";

/**
 * Why this test matters: a scan for a splat is often made indoors, or by
 * somebody who does not share the location. Such a recording holds no position
 * at all, and the recorder may only let it happen when this page opens it. So a
 * real recording is taken, everything that came from GPS is removed, and the
 * page must make the same of it as of the whole one.
 */

/** Actions that exist only because the phone knew where it was. */
const FROM_GPS =
  /^(gpsData\/(setZeroPos|recordGpsEvent|setColdStartOverrideEnabled)|refPoints\/)/;

/** The recording, whole or without a position, and how many actions went. */
async function recording(positions: boolean) {
  const whole = new Blob([sampleRecordingBytes()]);
  let removed = 0;
  const kept = await withZipBlobDirectory(whole, async (dir) => {
    const files: { path: string; data: Uint8Array<ArrayBuffer> }[] = [];
    for (const path of dir.names) {
      const blob = await dir.read(path);
      if (!positions && path.startsWith("refPoints/")) continue;
      if (!positions && /(^|\/)actions\/.*\.json$/.test(path)) {
        const { type } = JSON.parse(await blob.text()) as { type: string };
        if (FROM_GPS.test(type)) {
          removed++;
          continue;
        }
      }
      files.push({ path, data: new Uint8Array(await blob.arrayBuffer()) });
    }
    return files;
  });
  const file = new File([await packFilesAsZip(kept)], "scan.zip");
  return { file, removed };
}

describe("a recording without any position", () => {
  it("is read as the whole one is: photos, lens and depth", async () => {
    const [whole, without] = [await recording(true), await recording(false)];
    // 46 fixes, the origin, the cold start's switch and two of reference points.
    expect([whole.removed, without.removed]).toEqual([0, 50]);
    const [a, b] = [
      await readSplatInputs(whole.file),
      await readSplatInputs(without.file),
    ];
    if (a.kind !== "read" || b.kind !== "read") throw new Error("refused");
    expect(b.inputs.captures).toHaveLength(6);
    expect({ ...b.inputs, fingerprint: null }).toEqual({
      ...{ ...a.inputs, fingerprint: null },
    });
  });

  it("opens on the page and gives the trainer the same job", async () => {
    const jobs = [];
    for (const positions of [true, false]) {
      const v = visit(keptBed(LIVE_DIR), { windowM: 90 });
      await idle();
      await v.run.open((await recording(positions)).file);
      await idle();
      expect(v.store.getState().refusal).toBeNull();
      const sent = v.opened();
      if (sent?.type !== "open") throw new Error("nothing to train");
      jobs.push(sent.job);
    }
    expect(jobs[1]?.photos.length).toBeGreaterThan(0);
    expect(jobs[1]).toEqual(jobs[0]);
  });
});
