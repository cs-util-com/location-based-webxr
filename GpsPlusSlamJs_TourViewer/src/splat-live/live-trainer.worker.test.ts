import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Why this test matters: the training worker runs beside the largest memory a
 * phone gives this page, and it is loaded with every training. One import that
 * runs, anywhere below it, brings the whole library and its WebAssembly along,
 * and every other test still passes.
 */

const LIBRARY = "gps-plus-slam-js";
const FRAMEWORK = "gps-plus-slam-app-framework/";
const frameworkSrc = new URL(
  "../../../GpsPlusSlamJs_AppFramework/src/",
  import.meta.url,
);

/** The modules a source file loads when it runs: no `import type`, and none
 *  whose names are all types. */
function loadedBy(code: string): string[] {
  const found = code.matchAll(
    /^(?:import|export)\s+(?!type\b)(?:([^;"']*?)\s*from\s*)?["']([^"']+)["']/gm,
  );
  return [...found].flatMap(([, names = "", from = ""]) => {
    const list = /^\{([^}]*)\}$/.exec(names.trim())?.[1];
    const onlyTypes =
      list !== undefined &&
      list
        .split(",")
        .filter((name) => name.trim() !== "")
        .every((name) => name.trim().startsWith("type "));
    return onlyTypes ? [] : [from];
  });
}

/** The source file of `from`, imported by `file`; null for a package. */
function sourceOf(from: string, file: URL): URL | null {
  const base = from.startsWith(".")
    ? new URL(from.replace(/\.js$/, ""), file)
    : from.startsWith(FRAMEWORK)
      ? new URL(from.slice(FRAMEWORK.length), frameworkSrc)
      : null;
  if (base === null) return null;
  // The trainer's own files are JavaScript.
  const endings = [".ts", "/index.ts", ".js"];
  const found = endings
    .map((end) => `${base.href}${end}`)
    .find((href) => existsSync(fileURLToPath(href)));
  if (found === undefined) throw new Error(`no source for ${from}`);
  return new URL(found);
}

/** Every package the worker loads, each with the file that asks for it. */
function packagesBelow(entry: URL): Map<string, string> {
  const packages = new Map<string, string>();
  const seen = new Set<string>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file.href)) continue;
    seen.add(file.href);
    for (const from of loadedBy(readFileSync(file, "utf8"))) {
      const next = sourceOf(from, file);
      if (next === null) packages.set(from, file.pathname);
      else queue.push(next);
    }
  }
  return packages;
}

const here = (name: string) => new URL(name, import.meta.url);

describe("the training worker", () => {
  it("loads nothing of the library", () => {
    // The walk has to be able to find it at all.
    expect(
      packagesBelow(here("../splat-trainer/line-up.ts")).has(LIBRARY),
    ).toBe(true);
    expect(
      packagesBelow(here("./live-trainer.worker.ts")).get(LIBRARY),
    ).toBeUndefined();
  });
});
