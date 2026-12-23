import { readFileSync } from "node:fs";
import { encode } from "uqr";
import { describe, expect, it } from "vitest";

import { CODE_LINK, codePath, QR, QUIET, SHEET } from "./code";

const read = (file: string): string =>
  readFileSync(new URL(file, import.meta.url), "utf8");

describe("the code", () => {
  // Why this test matters: readers are asked to scan it. One wrong module may
  // still read on one phone and fail on the next.
  it("is what an encoder makes of the link", () => {
    const { data } = encode(CODE_LINK, {
      ecc: "L",
      maskPattern: 6,
      boostEcc: false,
      border: 0,
    });
    expect(
      data.map((row) => row.map((on) => (on ? "#" : ".")).join("")),
    ).toEqual([...QR]);
  });

  // Why this test matters: it hangs on a black wall, so nothing outside the
  // sheet helps a reader that needs the four empty modules of the standard.
  it("has the empty border the standard asks for", () => {
    expect(QUIET).toBeGreaterThanOrEqual(4);
    expect(SHEET).toBe(QR.length + 2 * QUIET);
  });

  // Why this test matters: without scripts the drawing in the last section is
  // the only code there is, and it is a copy of the modules.
  it("is the same in the picture for readers without scripts", () => {
    const figure = read("figures/code.html");
    expect(figure).toContain(`d="${codePath()}"`);
    expect(figure).toContain(`viewBox="0 0 ${SHEET} ${SHEET}"`);
    expect(figure).toContain(`href="${CODE_LINK}"`);
  });
});
