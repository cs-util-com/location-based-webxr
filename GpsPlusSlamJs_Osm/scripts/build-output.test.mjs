import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Why this suite matters: `dist` is what npm ships, and a published version
// can never be replaced. The source comments are working notes for this
// repository (decision codes, who asked for what), so the JavaScript must
// carry none of them, while the `.d.ts` files must keep their JSDoc because
// that is the API documentation an editor shows a consumer. Both halves hang
// on one build option, so the suite runs the real build into a temporary
// directory rather than trusting whatever `dist` happens to be on disk.

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const tsdownRun = join(
  dirname(require.resolve("tsdown/package.json")),
  "dist",
  "run.mjs",
);

let outDir;

function filesUnder(dir, suffix) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .map((entry) => join(entry.parentPath, entry.name));
}

/**
 * Every comment a JS file still carries: block comments and whole-line `//`
 * comments. Approximate (a string holding a slash-star would count), which errs
 * on the side of flagging, never of passing.
 */
function commentsIn(source) {
  const blocks = source.match(/\/\*[\s\S]*?\*\//g) ?? [];
  const lines = source.match(/^\s*\/\/.*$/gm) ?? [];
  return [...blocks, ...lines];
}

/**
 * Comments that are not source notes: the annotations a consumer's bundler
 * needs, legal comments, and the `//#region <module path>` markers rolldown
 * writes itself (they name a module, never say anything about it).
 */
const KEPT_COMMENT =
  /^\/\*\s*[@#]__(PURE|NO_SIDE_EFFECTS)__\s*\*\/$|@license|^\/\*!|^\s*\/\/!|^\s*\/\/#(region \.\.\/src\/[\w./-]+\.ts|endregion)$/;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), "osm-h3-build-"));
  execFileSync(
    process.execPath,
    [
      tsdownRun,
      "--config",
      join(packageRoot, "config", "tsdown.config.ts"),
      "--out-dir",
      outDir,
      "--logLevel",
      "error",
    ],
    { cwd: packageRoot, stdio: "pipe" },
  );
}, 180_000);

afterAll(() => {
  if (outDir !== undefined) rmSync(outDir, { recursive: true, force: true });
});

describe("the built package", () => {
  it("builds JavaScript and declarations (so the checks below are not vacuous)", () => {
    expect(filesUnder(outDir, ".js").length).toBeGreaterThan(50);
    expect(filesUnder(outDir, ".d.ts").length).toBeGreaterThan(50);
  });

  it("ships no source comment in any JavaScript file", () => {
    const offenders = filesUnder(outDir, ".js").flatMap((file) =>
      commentsIn(readFileSync(file, "utf8"))
        .filter((comment) => !KEPT_COMMENT.test(comment))
        .map((comment) => `${file}: ${comment.slice(0, 80)}`),
    );
    expect(offenders).toEqual([]);
  });

  it("has no decision code or owner note in a JavaScript comment", () => {
    const offenders = filesUnder(outDir, ".js").filter((file) =>
      commentsIn(readFileSync(file, "utf8")).some((comment) =>
        /DEC-|\bowner\b/i.test(comment),
      ),
    );
    expect(offenders).toEqual([]);
  });

  // Why this test matters: a decision code inside a STRING ships even with
  // every comment stripped (a corpus site's `reason` once carried one).
  it("has no decision code anywhere in the JavaScript, strings included", () => {
    const offenders = filesUnder(outDir, ".js").filter((file) =>
      /\bDEC-[A-Z0-9]/.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps the JSDoc in the declarations", () => {
    const declarations = filesUnder(outDir, ".d.ts")
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    // A doc comment on a public field of `RuleTable`, verbatim from the source.
    expect(declarations).toContain(
      "/** Free-form version stamp, e.g. the sheet's publication date. */",
    );
    expect((declarations.match(/\/\*\*/g) ?? []).length).toBeGreaterThan(500);
  });

  it("keeps the pure annotations bundlers tree-shake by", () => {
    const js = filesUnder(outDir, ".js")
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    expect(js).toContain("/* @__PURE__ */");
  });
});
