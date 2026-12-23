/**
 * The pages wait for no other site's stylesheet or script.
 *
 * WHY THIS TEST MATTERS. A browser runs no module script before every
 * stylesheet above it has arrived. The map library's stylesheet once came from
 * a public CDN: while that server did not answer, the whole page stayed empty,
 * and after the time-out the map had no layout (its tiles lay over the 3D view
 * and its buttons were gone). No browser spec could see it, because the specs
 * answered that request themselves.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { preprocessCSS, resolveConfig } from "vite";
import { describe, expect, it } from "vitest";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const page = (name: string) =>
  readFileSync(resolve(packageRoot, name), "utf8").replaceAll(
    /<!--[\s\S]*?-->/g,
    "",
  );

/** Every address the browser must fetch before the page can run. */
function neededFiles(html: string): string[] {
  const links = [...html.matchAll(/<link\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) =>
      /rel=["']?(?:stylesheet|modulepreload|preload)\b/.test(tag),
    )
    .map((tag) => /href=["']?([^"'\s>]*)/.exec(tag)?.[1] ?? "");
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']?([^"'\s>]*)/g)];
  const imports = [...html.matchAll(/@import\s+(?:url\()?["']?([^"')\s;]+)/g)];
  return [...links, ...[...scripts, ...imports].map((m) => m[1] ?? "")];
}

describe("the files the pages wait for", () => {
  it.each(["index.html", "gallery.html"])("%s: all come from us", (name) => {
    const files = neededFiles(page(name));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => /^(?:https?:)?\/\//.test(file))).toEqual([]);
  });

  it("index.html still carries the map library's rules, before its own", () => {
    // The page's rules win over the library's only by standing after them.
    const html = page("index.html");
    const library = html.indexOf('@import url("leaflet/dist/leaflet.css")');
    expect(library).toBeGreaterThan(html.indexOf("<style>"));
    expect(library).toBeLessThan(html.indexOf("{", html.indexOf("<style>")));
  });

  it("the build writes those rules into the page", async () => {
    // The browser specs run on the dev server, so an import the build left
    // alone would only show on the deployed page, as a map without a layout.
    const style = /<style>([\s\S]*?)<\/style>/.exec(page("index.html"))?.[1];
    const config = await resolveConfig(
      { root: packageRoot, configFile: false, logLevel: "silent" },
      "build",
    );
    const { code } = await preprocessCSS(
      style ?? "",
      resolve(packageRoot, "index.html.css"),
      config,
    );
    expect(code).not.toContain("@import");
    const library = code.indexOf(".leaflet-pane");
    expect(library).toBeGreaterThan(-1);
    expect(library).toBeLessThan(code.indexOf("--hud-bar-h"));
  });

  // Why this test matters: the "all come from us" check sees only what
  // `neededFiles` finds. A way of quoting that it cannot read would let an
  // outside file pass unseen, and the page would wait for another host.
  it.each([
    `<link rel="stylesheet" href="https://a.test/x">`,
    `<link href='https://a.test/x' rel='stylesheet'>`,
    `<link rel=stylesheet href=https://a.test/x>`,
    `<script src='https://a.test/x'></script>`,
    `<style>@import 'https://a.test/x';</style>`,
  ])("finds the outside file in %s", (html) => {
    expect(neededFiles(html)).toEqual(["https://a.test/x"]);
  });
});
