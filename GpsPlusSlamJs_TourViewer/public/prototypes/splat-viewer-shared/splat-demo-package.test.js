import { describe, expect, it } from "vitest";

import { packageFile, readPackage } from "./splat-demo-package.mjs";

/** A saved file of one stretch with these manifest fields, read back. The
 *  reader hands the splats on unread, so a few bytes stand for them. */
const reopened = (fields) => {
  const info = { number: 1, splat: "stretches/01.ply" };
  const manifest = { format: "splat-package", placeholder: false, stretches: [info], ...fields };
  return readPackage(
    packageFile({ manifest, stretches: [{ info, ply: new ArrayBuffer(8) }] }),
  );
};
const at = (atM) => ({ atM, position: [atM, 1.5, 0], look: [1, 0, 0] });

describe("the reader the splat viewer prototypes share", () => {
  // Why this test matters: the trainer page saves version 1 with the walked
  // line. A reader that knows only version 0 refuses every file saved today.
  it("opens a file with the walked line and joins its pieces", async () => {
    const { path, stretches } = await reopened({
      version: 1,
      line: [[at(0), at(1)], [at(5)]],
    });
    expect(path).toEqual([
      [0, 1.5, 0, 0],
      [1, 1.5, 0, 1],
      [5, 1.5, 0, 5],
    ]);
    expect(stretches.every((s) => s.ply !== null)).toBe(true);
  });

  // Why this test matters: a file without a usable line still holds the
  // splats, and the page has a way of its own to walk through them.
  it("opens a file without a line, or with a damaged one, as one without", async () => {
    for (const fields of [
      { version: 0 },
      { version: 1, line: null },
      { version: 1, line: [] },
      { version: 1, line: [[at(0), { ...at(1), position: [1, null, 0] }]] },
      { version: 1, line: [[at(0), null]] },
    ]) {
      expect((await reopened(fields)).path).toBeNull();
    }
  });

  // Why this test matters: a file from a later trainer may change the line or
  // the splats; opening it as if it were known would show a wrong walk.
  it("refuses a version it does not know", async () => {
    await expect(reopened({ version: 2 })).rejects.toMatchObject({ kind: "newer" });
  });
});
