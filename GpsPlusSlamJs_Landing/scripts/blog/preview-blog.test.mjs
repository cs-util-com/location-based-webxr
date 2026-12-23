import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { startPreview } from "./preview-blog.mjs";

// Why these tests matter: the preview exists to show a draft, and showing a
// draft is what the site build must never be able to do. Both halves are
// checked against the real thing: a running server, and the real command line.

const draft = (text) =>
  `<!--\nblog-meta\nstatus: draft\n-->\n# A draft\n\n${text}\n\n<!-- figure: map -->\n`;

/** @type {(() => unknown)[]} */
const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

const folders = () => {
  const root = mkdtempSync(join(tmpdir(), "blog-preview-test-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const wikiDir = join(root, "wiki");
  const pagesDir = join(root, "pages");
  mkdirSync(wikiDir);
  mkdirSync(join(pagesDir, "my-draft", "figures"), { recursive: true });
  writeFileSync(join(wikiDir, "My-draft.md"), draft("First text."));
  writeFileSync(
    join(pagesDir, "my-draft", "figures", "map.html"),
    "<b>first map</b>",
  );
  return { root, wikiDir, pagesDir };
};

describe("startPreview", () => {
  it("serves a draft and rebuilds when its text or its page changes", async () => {
    const { wikiDir, pagesDir } = folders();
    const preview = await startPreview({ wikiDir, pagesDir });
    cleanups.push(preview.close);
    const read = async () =>
      (await fetch(`${preview.url}my-draft/`, { cache: "no-store" })).text();

    expect(await read()).toMatch(/First text\.[\s\S]*first map/);

    writeFileSync(join(wikiDir, "My-draft.md"), draft("Second text."));
    await vi.waitFor(async () => expect(await read()).toContain("Second"), {
      timeout: 30_000,
      interval: 50,
    });

    writeFileSync(
      join(pagesDir, "my-draft", "figures", "map.html"),
      "<b>second map</b>",
    );
    await vi.waitFor(async () => expect(await read()).toContain("second map"), {
      timeout: 30_000,
      interval: 50,
    });
  }, 90_000);
});

describe("the site build's command line", () => {
  it("withholds a draft whatever it is asked", () => {
    const { root, wikiDir } = folders();
    const outDir = join(root, "out");

    const log = execFileSync(
      process.execPath,
      [
        join(dirname(fileURLToPath(import.meta.url)), "build-blog.mjs"),
        ...["--wiki", wikiDir, "--out", outDir],
        ...["--drafts", "--preview", "--preparePosts", "all"],
      ],
      { encoding: "utf8" },
    );

    expect(log).toMatch(/0 published, 1 draft/);
    expect(existsSync(join(outDir, "blog", "index.html"))).toBe(true);
    expect(existsSync(join(outDir, "blog", "my-draft"))).toBe(false);
  }, 30_000);
});
