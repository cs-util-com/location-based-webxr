/**
 * Why this test matters: the AR page draws the desktop inspector's own
 * panels, so one import too many in any of them would load the desktop's
 * lock, its docked layout or the 3D editor on a phone in AR, and nobody
 * would see it happen. It follows what the modules of this folder load,
 * dynamic imports too; an `import type` loads nothing.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.dirname(HERE);

/** What `source` imports or passes on while it runs. */
function loads(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return [
    ...code.matchAll(
      /^\s*(?:import|export)\s+(?!type\b)(?:[\w*{][^;"]*?\sfrom\s+)?"([^"]+)"/gm,
    ),
    ...code.matchAll(/\bimport\(\s*"([^"]+)"/g),
  ].map(([, from]) => from ?? "");
}

/** Every module that `entries` load, by its path under `src/` or its
 *  package's name, with one module that loads it. */
function reached(entries: readonly string[]): Map<string, string> {
  const by = new Map(entries.map((entry) => [entry, "the page"]));
  for (const [file] of by) {
    const at = path.join(SRC, file);
    if (!file.endsWith(".ts") || !existsSync(at)) continue;
    for (const from of loads(readFileSync(at, "utf8"))) {
      const to = from.startsWith(".")
        ? path.posix
            .join(path.posix.dirname(file), from)
            .replace(/\.js$/, ".ts")
        : from;
      if (!by.has(to)) by.set(to, file);
    }
  }
  return by;
}

/** Not to be loaded. Two files beside the 3D editor may be: the plain maths
 *  that lay out the hand's controls, and the drawing of the ring, which AR
 *  shares with the 3D view and which loads three and those sums alone. */
const LEFT_OUT =
  /^editor3d\/(?!(?:gizmo-maths|editor3d-gizmo)\.ts$)|editor-kit|dockview|\/edit-(lock|entrances)\.ts$|\/editor-shell\.ts$|\/dock-[\w-]+\.ts$|\/editor-session\.ts$/;

describe("what the AR edit's modules load", () => {
  const own = readdirSync(HERE)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => `ar-edit/${name}`);

  it("neither the desktop's lock and docks, nor the 3D editor, nor the kit", () => {
    for (const entry of own) {
      const found = [...reached([entry])].filter(([file]) =>
        LEFT_OUT.test(file),
      );
      expect({ entry, found }).toEqual({ entry, found: [] });
    }
  });

  it("and the walk follows the panels to their last part", () => {
    const files = reached(["ar-edit/ar-panels.ts"]);
    expect([...files.keys()]).toEqual(
      expect.arrayContaining([
        "editor/kind-panels/video-preview.ts",
        "editor/look-only.ts",
        "editor/long-text/long-text-writer.ts",
      ]),
    );
    // The desktop's shell is where the walk finds what is left out here.
    const desktop = reached(["editor/editor-shell/editor-shell.ts"]);
    expect(desktop.has("editor/edit-lock.ts")).toBe(true);
  });
});
