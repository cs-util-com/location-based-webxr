import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { pickQueryKnobs } from "./perf-log.js";

const SRC = dirname(fileURLToPath(import.meta.url));

/** The link's keys a perf log leaves out on purpose, by reason. */
const LEFT_OUT = [
  // The place.
  ...["lat", "lng", "site", "near"],
  // The view: where the camera is, and where it looks.
  ...["clat", "clng", "cdist", "cyaw", "cpitch"],
  // When the user looked at the place.
  ...["date", "time", "now"],
  // The light dialog's colours and strengths: how it looks, not what is drawn.
  "light",
  // AR only, and the e2e's shadow check: neither is what a log measures.
  ...["sunShadow", "autoElevation", "shadowCheck"],
];

/** The page's own source files, tests aside. */
function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => join(SRC, name));
}

/** A key as it is written: a literal, or an upper-case constant's name. */
const KEY = String.raw`(?:"(\w+)"|([A-Z][A-Z_]+)\b)`;
const READS = [
  // `params.get("key")`, `new URLSearchParams(search).get("key")`
  String.raw`(?:[pP]arams|URLSearchParams\([\w.]*\))\s*\.(?:get|has)\(\s*`,
  // `numberIn(params, "key")` and the other readers that take the key
  String.raw`(?:numberIn|clampedKnob|switchOn)\(\s*(?:\w+|new URLSearchParams\([\w.]*\)),\s*`,
].map((before) => new RegExp(before + KEY, "g"));

/** The query keys one source file reads. */
function keysReadIn(source: string): string[] {
  return READS.flatMap((read) =>
    [...source.matchAll(read)].map(([, literal, constant]) => {
      if (literal !== undefined) return literal;
      const value = new RegExp(`const ${constant} = "(\\w+)"`).exec(source);
      if (value?.[1] === undefined) {
        throw new Error(`the query key ${constant} has no literal in its file`);
      }
      return value[1];
    }),
  );
}

describe("the link's keys and the perf log", () => {
  // WHY THIS TEST MATTERS: the report keeps an allow list of keys, so a new
  // switch is silently missing from it, and a log measured with the switch
  // on reads as the default page. Every key the page reads must therefore be
  // named: as a knob of the report, or here as left out with its reason.
  // Equality holds the scan honest too: a key read in a way it cannot see
  // fails once it is named.
  it("names every key the page reads, as a knob or as left out", () => {
    const read = new Set(
      sourceFiles().flatMap((file) => keysReadIn(readFileSync(file, "utf8"))),
    );
    const named = [...Object.keys(pickQueryKnobs("")), ...LEFT_OUT];
    expect([...read].sort()).toEqual([...named].sort());
  });
});
