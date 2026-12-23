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
import { afterEach, expect, it, vi } from "vitest";
import { readDoubts, readManifest, trimCutLine } from "./region-store";

vi.mock("node:fs", { spy: true });
afterEach(() => vi.mocked(writeFileSync).mockReset());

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

// Why this test matters: folders built before empty cells were recorded exist,
// and took hours. They must stay readable, and their tiles must count as "not
// recorded" and never as "had elements", also after a new build added others.
it("counts the tiles of an older build as unrecorded, and reads them", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "region-store-"));
  const [old, whole, refused] = [
    "871f8309bffffff",
    "871f832adffffff",
    "871f832a5ffffff",
  ];
  appendFileSync(
    path.join(folder, "manifest.jsonl"),
    `{"cell":"${old}"}\n{"cell":"${whole}","empty":false}\n{"notKept":"${refused}"}\n`,
  );
  expect([...readManifest(folder).keys()]).toEqual([old, whole]);
  expect(readDoubts(folder)).toEqual({
    withoutElements: new Set([refused]),
    unrecorded: 1,
  });
  rmSync(folder, { recursive: true });
});
