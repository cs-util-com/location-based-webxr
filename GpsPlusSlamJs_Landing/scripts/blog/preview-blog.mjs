#!/usr/bin/env node
// @ts-check
/**
 * preview-blog.mjs - the blog on this machine while a post is being designed.
 *
 * Builds the blog into a temporary folder, serves it, and rebuilds and reloads
 * the browser when the wiki, a page folder or a local module changes. It shows
 * DRAFTS as if they were published. That happens in this file alone, and its
 * output never leaves the temporary folder, so the site build cannot do it.
 *
 *     pnpm run preview:blog --wiki ../../location-based-webxr.wiki
 */

import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { createServer } from "vite";

import { BLOG_PAGES_DIR, buildBlog } from "./build-blog.mjs";

/** @typedef {import('./post-meta.mjs').Post} Post */

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * @param {Post[]} posts
 * @returns {Post[]} every page that has a URL, as if it were published
 */
function showDrafts(posts) {
  return posts
    .filter((post) => post.slug !== "")
    .map((post) => ({ ...post, status: "published" }));
}

/**
 * @param {object} options
 * @param {string} options.wikiDir folder with the wiki's markdown pages
 * @param {string} options.pagesDir folder with the page folders
 * @param {number} [options.port] the next free one is taken when it is in use
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 * @throws {Error} when the first build fails; a later failure is logged and
 *   shown in the browser, and the last good build stays served
 */
export async function startPreview({
  wikiDir,
  pagesDir,
  port = 5199,
  log = () => {},
}) {
  // Resolved, because Vite compares real paths and a temp folder may be a link.
  const outDir = realpathSync.native(
    mkdtempSync(join(tmpdir(), "blog-preview-")),
  );
  const build = () =>
    buildBlog({
      wikiDir,
      pagesDir,
      outDir,
      origin: "http://localhost",
      preparePosts: showDrafts,
      warn: (line) => log(`WARNING: ${line}`),
    });
  await build();

  const server = await createServer({
    configFile: false,
    root: outDir,
    publicDir: join(packageDir, "public"),
    appType: "mpa",
    logLevel: "warn",
    optimizeDeps: { noDiscovery: true },
    server: { port },
  });

  let building = false;
  let stale = false;
  const rebuild = async () => {
    stale = true;
    if (building) {
      return;
    }
    building = true;
    while (stale) {
      stale = false;
      try {
        await build();
        server.ws.send({ type: "full-reload" });
        log("rebuilt");
      } catch (error) {
        const { message, stack = "" } = /** @type {Error} */ (error);
        server.ws.send({ type: "error", err: { message, stack } });
        log(`BUILD FAILED, still showing the last good one: ${message}`);
      }
    }
    building = false;
  };
  // The page scripts may import the landing page's modules.
  const sources = [wikiDir, pagesDir, join(packageDir, "src")].map((dir) =>
    resolve(dir),
  );
  server.watcher.add(sources);
  server.watcher.on("all", (_event, file) => {
    // The watcher also reports the build's own output.
    if (sources.some((dir) => resolve(file).startsWith(dir))) {
      void rebuild();
    }
  });

  await server.listen();
  return {
    url: `${server.resolvedUrls?.local[0] ?? ""}blog/`,
    close: async () => {
      await server.close();
      rmSync(outDir, { recursive: true, force: true });
    },
  };
}

// CLI entry, skipped when imported by tests.
if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  const { values } = parseArgs({
    options: { wiki: { type: "string" }, port: { type: "string" } },
  });
  const preview = await startPreview({
    wikiDir: resolve(
      values.wiki ?? join(packageDir, "../../location-based-webxr.wiki"),
    ),
    pagesDir: BLOG_PAGES_DIR,
    ...(values.port ? { port: Number(values.port) } : {}),
    log: (line) => console.log(line),
  });
  console.log(`Blog preview, drafts included: ${preview.url}`);
  process.once("SIGINT", () => void preview.close().then(() => process.exit()));
}
