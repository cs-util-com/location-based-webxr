import { expect, it, vi } from "vitest";
import { EXAMPLE_PLACES, prefill } from "./prefill-cells.mjs";

it("reports how many missing cells the maximum left unasked", async () => {
  // Why: a cell outside the run will never get a retry from the store.
  const lines = [];
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  try {
    await prefill({
      base: "https://tiles.example",
      places: EXAMPLE_PLACES.slice(0, 1),
      fill: true,
      max: 2,
      pause: async () => undefined,
      log: (line) => lines.push(line),
    });
    expect(lines.at(-1)).toContain("5 never asked");
  } finally {
    vi.unstubAllGlobals();
  }
});
