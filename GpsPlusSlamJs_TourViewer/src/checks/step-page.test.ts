import { describe, expect, it } from "vitest";
import {
  browserStorage,
  errorText,
  loadKept,
  roundNumbers,
  saveKept,
} from "./step-page";

describe("errorText", () => {
  // Why this test matters: some browser errors carry a name and no words, and
  // "It did not work:" alone helps nobody.
  it("names an error that has no words", () => {
    const silent = new Error("");
    silent.name = "InvalidStateError";
    expect(errorText(silent)).toBe("InvalidStateError");
    expect(errorText(new Error("The link broke."))).toBe("The link broke.");
  });
});

describe("a browser that forbids its storage", () => {
  // Why this test matters: it throws on the mere look at its storage, and the
  // page would stay empty. It has to work, and to know that nothing is kept.
  it("gives one that keeps nothing, and says so", () => {
    const doc = {
      get defaultView(): Window {
        throw new DOMException("denied", "SecurityError");
      },
    } as unknown as Document;
    const storage = browserStorage(doc);
    expect(saveKept(storage, "key", { runs: [1] })).toBe(false);
    const isNumber = (v: unknown): v is number => typeof v === "number";
    expect(loadKept(storage, "key", "runs", isNumber)).toEqual({
      entries: [],
      failures: [],
    });
  });
});

describe("roundNumbers", () => {
  // Why this test matters: rounding that also hit very small values would turn
  // them into 0.
  it("rounds to a thousandth but keeps very small values", () => {
    const text = JSON.stringify([1.23456, 0.00001, 7, "1.23456"], roundNumbers);
    expect(JSON.parse(text)).toEqual([1.235, 0.00001, 7, "1.23456"]);
  });
});
