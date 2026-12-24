import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deviceFacts } from "./device-facts";

beforeEach(() => {
  for (const name of ["COMMIT", "TIME"]) {
    vi.stubGlobal(`__BUILD_${name}__`, "x");
  }
  for (const name of ["APP", "LIB", "FW"]) {
    vi.stubGlobal(`__${name}_VERSION__`, "x");
  }
});
afterEach(() => vi.unstubAllGlobals());

// Why this test matters: the model is a nice extra. A browser that refuses to
// name it must not keep a file of results or a log on the phone.
it("describes the phone when the browser refuses its model", async () => {
  vi.stubGlobal("navigator", {
    userAgent: "Browser",
    userAgentData: {
      getHighEntropyValues: () => Promise.reject(new Error("refused")),
    },
  });
  await expect(deviceFacts()).resolves.toEqual({
    userAgent: "Browser",
    commit: "x",
    built: "x",
  });
});
