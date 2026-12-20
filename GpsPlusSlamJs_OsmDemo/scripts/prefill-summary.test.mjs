import { expect, it, vi } from "vitest";
import { EXAMPLE_PLACES, prefill } from "./prefill-cells.mjs";

it.each([2, 7])(
  "lists failed asks before the summary with --max=%i",
  async (max) => {
    // Why: even a failed ask must leave the count outside the run easy to find.
    const lines = [];
    vi.stubGlobal(
      "fetch",
      async (_, init) =>
        new Response(null, { status: init.method === "HEAD" ? 404 : 500 }),
    );
    try {
      await prefill({
        base: "https://tiles.example",
        places: EXAMPLE_PLACES.slice(0, 1),
        fill: true,
        max,
        pause: async () => undefined,
        log: (line) => lines.push(line),
      });
      expect(lines.at(-1)).toContain(`${7 - max} never asked due to --max`);
      expect(lines.at(-2)).toContain("answered 500");
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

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
