import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { trimCutLine } from "./region-store";

vi.mock("node:fs", { spy: true });

// Why this test matters: the manifest is the only record of hours of work.
// Writing it anew empties it first, so a run killed at that moment would lose
// every line and not just the cut one.
it("trims a cut line without writing the whole lines again", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "region-store-"));
  const file = path.join(folder, "manifest.jsonl");
  appendFileSync(file, '{"cell":"a"}\n{"cell":"b"}\n{"cell":"\u00e9');
  vi.mocked(writeFileSync).mockImplementation(() => {
    truncateSync(file, 0);
    throw new Error("killed");
  });
  try {
    trimCutLine(folder);
  } catch {
    // What is left in the file is the point.
  }
  expect(readFileSync(file, "utf8")).toBe('{"cell":"a"}\n{"cell":"b"}\n');
  rmSync(folder, { recursive: true });
});
