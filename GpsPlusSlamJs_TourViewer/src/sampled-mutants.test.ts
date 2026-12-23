/**
 * The mutant lists of `scripts/sampled-mutants.mjs` (`scripts/fixtures/`),
 * held against the sources they change.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const inPackage = (path: string) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));

interface MutantList {
  tests: string[];
  mutants: { name: string; file: string; from: string; to: string }[];
}

const LISTS = readdirSync(inPackage("scripts/fixtures"))
  .filter((name) => name.endsWith(".mutants.json"))
  .map((name) => ({
    name,
    list: JSON.parse(
      readFileSync(inPackage(`scripts/fixtures/${name}`), "utf8"),
    ) as MutantList,
  }));

// Why these tests matter: the lists run by hand only. A mutant whose source
// text is gone, or stands twice, is not applied, and a test file that was
// renamed is not run: either way the list says nothing about the code, and
// eight entries had gone stale that way before anybody ran it.
describe("the sampled mutants", () => {
  it("has a list", () => {
    expect(LISTS.map((l) => l.name)).toContain("creator-setup.mutants.json");
  });

  it.each(LISTS)("name a text that is in its file once: $name", ({ list }) => {
    const text = (file: string) =>
      readFileSync(inPackage(file), "utf8").replaceAll("\r\n", "\n");
    expect(
      list.mutants
        .map((m) => ({
          name: m.name,
          times: text(m.file).split(m.from).length - 1,
        }))
        .filter((m) => m.times !== 1),
    ).toEqual([]);
    expect(list.mutants.filter((m) => m.to === m.from)).toEqual([]);
    expect(new Set(list.mutants.map((m) => m.name)).size).toBe(
      list.mutants.length,
    );
  });

  it.each(LISTS)("name test files that exist: $name", ({ list }) => {
    expect(list.tests.filter((file) => !existsSync(inPackage(file)))).toEqual(
      [],
    );
  });
});
