/**
 * The allocation stands alone: no grid package, no renderer, no page, and no
 * kind of any app.
 */

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, "..");
const nameOf = (file: string) => relative(SRC, file).replaceAll("\\", "/");

/** What a source file imports, types and lazy imports included. */
function importsOf(source: string): string[] {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");
  const found = code.matchAll(
    /\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g,
  );
  return [...found].map(([, from, bare]) => from ?? bare ?? "");
}

/** Every file reached from some files, and every package they import. */
function reachedFrom(starts: readonly string[]) {
  const files = new Set<string>();
  const packages: string[] = [];
  const open = [...starts];
  for (let file = open.pop(); file !== undefined; file = open.pop()) {
    if (files.has(file)) continue;
    files.add(file);
    for (const name of importsOf(readFileSync(file, "utf8"))) {
      if (name.startsWith(".")) {
        open.push(resolve(dirname(file), name.replace(/\.js$/, ".ts")));
      } else packages.push(`${nameOf(file)} imports ${name}`);
    }
  }
  return { files: [...files].map(nameOf), packages };
}

const all = readdirSync(HERE).map((name) => join(HERE, name));
const production = all.filter((file) => /(?<!\.test)\.ts$/.test(file));

describe("the split of the allocation from everything else", () => {
  // Why this test matters: the check below is only as good as what it reads. A
  // form of import it does not see would pass unnoticed.
  it("sees every form of import, and none in a comment", () => {
    const source = [
      'import { a } from "one";',
      'import type {\n  B,\n} from "two";',
      'export * from "three";',
      'import "four";',
      'const five = await import("five");',
      '// import "six";',
      '/* import { s } from "seven"; */',
    ].join("\n");
    expect(importsOf(source)).toEqual(["one", "two", "three", "four", "five"]);
  });

  // Why this test matters: an app with another grid, a server or a worker uses
  // the allocation as it is. One import anywhere below would bring h3-js,
  // three.js or a page along. That holds for the files it borrows as well.
  it("imports no package, not even through another file", () => {
    const { files, packages } = reachedFrom(production);
    // It borrows from the rest of the package, or nothing would be followed.
    expect(files.some((file) => !file.startsWith("allocate/"))).toBe(true);
    expect(packages).toEqual([]);
  });

  // Why this test matters: the two ways out that name no package. A file outside
  // this one may belong to an app, and `three/` holds what draws.
  it("reaches no file outside the package, and none that draws", () => {
    const { files } = reachedFrom(production);
    expect(files.filter((file) => /^(\.\.|three\/)/.test(file))).toEqual([]);
  });

  // Why this test matters: which kinds there are is the app's data. A name in
  // here would be a rule that no table shows.
  it("names no kind of an app", () => {
    const kinds =
      /restingArea|questGiver|battleArea|spawnPoint|treasureReward/i;
    const own = fileURLToPath(import.meta.url);
    const naming = all.filter(
      (file) =>
        resolve(file) !== resolve(own) &&
        kinds.test(readFileSync(file, "utf8")),
    );
    expect(naming.map(nameOf)).toEqual([]);
  });
});
