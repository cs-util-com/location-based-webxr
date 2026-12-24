import { describe, expect, it } from "vitest";

import { rowFor, rowOfText } from "./draws.js";

describe("rowFor", () => {
  // Why this test matters: players share places by seed. A changed number
  // moves every place that was ever shared.
  it("keeps its first numbers for ever", () => {
    const row = rowFor(7, "kiosk", "a-field");
    expect([row(), row(), row()]).toMatchInlineSnapshot(`
      [
        0.6014962177723646,
        0.9143618296366185,
        0.35926892259158194,
      ]
    `);
  });

  // Why this test matters: were the names just joined, two kinds could get one
  // row and always want the same fields.
  it("keeps kind and field apart", () => {
    expect(rowFor(1, "a/b", "c")()).not.toBe(rowFor(1, "a", "b/c")());
    expect(rowFor(1, "a", "b")()).not.toBe(rowFor(2, "a", "b")());
  });

  // Why this test matters: `checkRules` refuses such a name for this reason. An
  // app that names its rows itself has to know that the error exists.
  it("throws for half of a character in a name", () => {
    expect(() => rowFor(1, "kiosk\uD800", "a")).toThrow(URIError);
    expect(() => rowFor(1, "kiosk", "\uDC00")).toThrow(URIError);
  });

  // Why this test matters: "one field in 4" is only true when the first
  // numbers of fields with nearly equal ids are spread evenly.
  it("spreads the first numbers of neighbouring ids evenly", () => {
    const tenths = new Array<number>(10).fill(0);
    for (let i = 0; i < 20_000; i++) {
      const id = `8a1f8d7a${i.toString(16).padStart(4, "0")}fff`;
      const tenth = Math.floor(rowFor(7, "kiosk", id)() * 10);
      tenths[tenth] = (tenths[tenth] ?? 0) + 1;
    }
    for (const count of tenths)
      expect(Math.abs(count - 2000)).toBeLessThan(200);
  });
});

describe("rowOfText", () => {
  // Why this test matters: 1 would be past the end of every list that a number
  // picks from.
  it("stays from 0 to below 1", () => {
    const row = rowOfText("any");
    for (let i = 0; i < 10_000; i++) {
      const value = row();
      expect(value >= 0 && value < 1).toBe(true);
    }
  });
});
