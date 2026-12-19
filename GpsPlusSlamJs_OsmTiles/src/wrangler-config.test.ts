import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const CONFIG = readFileSync(
  new URL("../wrangler.toml", import.meta.url),
  "utf8",
);

/** The `key = value` lines of one `[table]` of the file. */
function table(name: string): Record<string, string> {
  const body = CONFIG.split(`\n[${name}]\n`)[1]?.split("\n[")[0] ?? "";
  return Object.fromEntries(
    [...body.matchAll(/^(\w+)\s*=\s*(.+?)\s*$/gm)].map((m) => [m[1], m[2]]),
  );
}

describe("wrangler.toml", () => {
  it("keeps request logs off: they would hold a visitor's IP address with the area asked for", () => {
    // Why this test matters: the runtime logs every request by default, its
    // headers included, and the privacy page says that our log does not note
    // who asked for an area.
    expect(table("observability.logs")).toMatchObject({
      enabled: "true",
      invocation_logs: "false",
    });
    expect(CONFIG).not.toMatch(/^\s*invocation_logs\s*=\s*true/m);
    expect(CONFIG).not.toMatch(/^\[observability(\.traces)?\]/m);
  });
});
