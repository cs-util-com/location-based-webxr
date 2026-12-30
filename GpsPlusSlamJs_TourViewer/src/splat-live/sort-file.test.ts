/**
 * Why these tests matter: one button takes both kinds of file. A recording
 * taken for a splat is refused as damaged, a splat taken for a recording asks
 * for a graphics card it does not need.
 */
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it, vi } from "vitest";

import { plyOf, tinyPackage } from "../checks/splat-view/tiny-package.js";
import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { sortFile } from "./sort-file.js";

const PLY = plyOf([{ position: [0, 0, 0], colour: [1, 0, 0], radiusM: 1 }]);

describe("sortFile", () => {
  it("knows a recording and a saved splat", async () => {
    const { file } = await buildSyntheticRecording({ frames: 6 });
    expect(await sortFile(file)).toBe("recording");
    expect(await sortFile(await tinyPackage([PLY]))).toBe("saved");
  });

  // Why: each has other words, and only one of them is helped by a new copy.
  it("says why a file is neither", async () => {
    const other = await packFilesAsZip([{ path: "a.txt", data: "a" }]);
    expect(await sortFile(other)).toBe("neither");
    expect(await sortFile(new Blob(["no zip"]))).toBe("neither");
    expect(await sortFile(new Blob([]))).toBe("neither");
    const whole = await tinyPackage([PLY]);
    expect(await sortFile(whole.slice(0, whole.size * 0.6))).toBe("damaged");
    vi.spyOn(whole, "slice").mockImplementation(() => {
      throw new DOMException("moved", "NotReadableError");
    });
    expect(await sortFile(whole)).toBe("unreadable");
  });
});
