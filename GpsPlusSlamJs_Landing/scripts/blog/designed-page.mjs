// @ts-check
/**
 * designed-page.mjs - reads and bundles the page folders in `blog-pages/`.
 *
 * A folder named like a post's slug gives that post its own design. It holds
 * repository files only, so everything read here is trusted, unlike the wiki
 * text it is combined with. That is also why a mistake here THROWS: it is a
 * bug in a reviewed commit, while a mistake in the wiki may be typed by anyone
 * at any time and must never fail the site build (`renderDesignedContent` in
 * `render.mjs` drops and logs those).
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * @typedef {object} DesignedPage
 * @property {string} slug the post this folder designs
 * @property {string} dir absolute path of the folder
 * @property {Map<string, string>} figures name -> HTML fragment
 * @property {string[]} requires figures the page does not work without
 * @property {string | undefined} template `page.html`, the inside of `<main>`
 * @property {string | undefined} css `style.css`
 * @property {'add' | 'replace'} style whether `css` follows the shared style
 *   or takes its place
 * @property {boolean} hasScript there is a `main.ts`
 * @property {{ alt?: string } | undefined} card there is an `og-card.png`
 */

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLOT_RE = /\{\{\s*(\w+)\s*\}\}/g;
const SLOTS = ["title", "description", "date", "tags", "content"];
const CARD_SIZE = "1200x630";

/**
 * @param {string} dir
 * @param {string} name
 * @returns {string | undefined} the file's text, undefined when absent
 */
function readOptional(dir, name) {
  const file = join(dir, name);
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

/**
 * @param {string} dir
 * @returns {Map<string, string>}
 */
function readFigures(dir) {
  const figuresDir = join(dir, "figures");
  const figures = new Map();
  if (!existsSync(figuresDir)) {
    return figures;
  }
  for (const file of readdirSync(figuresDir)) {
    if (!file.endsWith(".html")) {
      continue;
    }
    const name = file.slice(0, -".html".length);
    if (!NAME_RE.test(name)) {
      throw new Error(
        `blog-pages: ${join(figuresDir, file)} can never be placed; name it ` +
          `with lowercase letters, digits and single dashes`,
      );
    }
    figures.set(name, readFileSync(join(figuresDir, file), "utf8"));
  }
  return figures;
}

/**
 * @param {string} dir
 * @param {Map<string, string>} figures
 * @returns {{ style: 'add' | 'replace', requires: string[], cardAlt?: string }}
 */
function readOptions(dir, figures) {
  const {
    style = "add",
    requires = [],
    cardAlt,
    ...unknown
  } = JSON.parse(readOptional(dir, "page.json") ?? "{}");
  const problems = Object.keys(unknown).map((key) => `unknown key "${key}"`);
  if (style !== "add" && style !== "replace") {
    problems.push('"style" must be "add" or "replace"');
  }
  if (!Array.isArray(requires)) {
    problems.push('"requires" must be a list of figure names');
  } else {
    for (const name of requires.filter((name) => !figures.has(name))) {
      problems.push(`required figure "${name}" has no figures/${name}.html`);
    }
  }
  if (cardAlt !== undefined && typeof cardAlt !== "string") {
    problems.push('"cardAlt" must be a text');
  }
  if (problems.length > 0) {
    throw new Error(
      `blog-pages: ${join(dir, "page.json")}: ${problems.join("; ")}`,
    );
  }
  return { style, requires, cardAlt };
}

/**
 * @param {string} dir
 * @returns {string | undefined}
 */
function readTemplate(dir) {
  const template = readOptional(dir, "page.html");
  if (template === undefined) {
    return undefined;
  }
  const slots = [...template.matchAll(SLOT_RE)].map((match) => match[1] ?? "");
  const unknown = slots.filter((slot) => !SLOTS.includes(slot));
  if (unknown.length > 0) {
    throw new Error(
      `blog-pages: ${join(dir, "page.html")}: unknown slot ${unknown.join(", ")}`,
    );
  }
  if (slots.filter((slot) => slot === "content").length !== 1) {
    throw new Error(
      `blog-pages: ${join(dir, "page.html")} must hold {{content}} exactly ` +
        `once, or the post's text would be lost or doubled`,
    );
  }
  return template;
}

/**
 * @param {string} dir
 * @returns {boolean} true when the folder has a social card of the right size
 */
function hasCard(dir) {
  const file = join(dir, "og-card.png");
  if (!existsSync(file)) {
    return false;
  }
  // A PNG starts with an 8 byte signature and the IHDR chunk, whose width and
  // height are the two big-endian words at offset 16.
  const png = readFileSync(file);
  const size =
    png.length >= 24 && png.toString("latin1", 1, 4) === "PNG"
      ? `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`
      : "not a PNG";
  if (size !== CARD_SIZE) {
    throw new Error(`blog-pages: ${file} must be ${CARD_SIZE}, is ${size}`);
  }
  return true;
}

/**
 * Read every page folder.
 *
 * @param {string | undefined} pagesDir `blog-pages/`; a missing folder means
 *   that no post has its own page
 * @returns {Map<string, DesignedPage>} by slug
 * @throws {Error} when a folder is not usable as written, naming the file
 */
export function loadDesignedPages(pagesDir) {
  /** @type {Map<string, DesignedPage>} */
  const pages = new Map();
  if (pagesDir === undefined || !existsSync(pagesDir)) {
    return pages;
  }
  for (const entry of readdirSync(pagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const slug = entry.name;
    const dir = join(pagesDir, slug);
    if (!NAME_RE.test(slug)) {
      throw new Error(`blog-pages: ${dir} is not named like a post's slug`);
    }
    const figures = readFigures(dir);
    const { style, requires, cardAlt } = readOptions(dir, figures);
    const css = readOptional(dir, "style.css");
    if (style === "replace" && css === undefined) {
      throw new Error(
        `blog-pages: ${dir} replaces the shared style but has no style.css`,
      );
    }
    pages.set(slug, {
      slug,
      dir,
      figures,
      requires,
      template: readTemplate(dir),
      css,
      style,
      hasScript: existsSync(join(dir, "main.ts")),
      card: hasCard(dir) ? { alt: cardAlt } : undefined,
    });
  }
  return pages;
}

/**
 * Fill a page template. One pass over the TEMPLATE, so a value that itself
 * contains `{{content}}` or a `$&` stays the text it is.
 *
 * @param {string} template checked by {@link loadDesignedPages}
 * @param {Record<string, string>} values already escaped
 * @returns {string}
 */
export function fillTemplate(template, values) {
  return template.replace(SLOT_RE, (_, slot) => values[slot] ?? "");
}

/**
 * Bundle a page's `main.ts` into hashed files in `outDir`.
 *
 * Vite is imported only here, so a blog without page scripts never loads it.
 * `configFile: false`: the package's own config describes the landing page.
 *
 * @param {DesignedPage} page with `hasScript`
 * @param {string} outDir the post's output folder
 * @returns {Promise<{ script: string, stylesheets: string[] }>} root-absolute
 *   URLs of the entry and of the style sheets it imports
 */
export async function bundlePageScript(page, outDir) {
  const { build } = await import("vite");
  const base = `/blog/${page.slug}/`;
  const result = await build({
    configFile: false,
    root: page.dir,
    base,
    publicDir: false,
    logLevel: "warn",
    build: {
      outDir,
      emptyOutDir: false,
      assetsDir: "",
      // three.js alone is above Vite's default limit of 500 kB.
      chunkSizeWarningLimit: 1000,
      rollupOptions: { input: join(page.dir, "main.ts") },
    },
  });
  // One input and no watch mode: a single output whose first chunk is the entry.
  const { output } = /** @type {import('vite').Rollup.RollupOutput} */ (result);
  const entry = output[0];
  return {
    script: base + entry.fileName,
    stylesheets: [...(entry.viteMetadata?.importedCss ?? [])].map(
      (file) => base + file,
    ),
  };
}
