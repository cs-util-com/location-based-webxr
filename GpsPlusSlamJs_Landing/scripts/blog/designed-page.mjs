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

import { thirdPartyLicences } from "../../../scripts/third-party-licences.mjs";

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
 * @property {boolean} designed the folder changes the page itself; false when
 *   it only holds a card, whose post keeps the plain layout
 */

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLOT_RE = /\{\{\s*(\w+)\s*\}\}/g;
const SLOTS = ["title", "description", "date", "tags", "intro", "content"];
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
  const file = join(dir, "page.json");
  /** @type {unknown} */
  let options;
  try {
    options = JSON.parse(readOptional(dir, "page.json") ?? "{}");
  } catch (error) {
    throw new Error(`blog-pages: ${file} is not valid JSON`, { cause: error });
  }
  if (
    typeof options !== "object" ||
    options === null ||
    Array.isArray(options)
  ) {
    throw new Error(`blog-pages: ${file} must hold an object: { ... }`);
  }
  const {
    style = "add",
    requires = [],
    cardAlt,
    ...unknown
  } = /** @type {Record<string, any>} */ (options);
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
    throw new Error(`blog-pages: ${file}: ${problems.join("; ")}`);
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
  /** @param {string} name */
  const count = (name) => slots.filter((slot) => slot === name).length;
  const unknown = slots.filter((slot) => !SLOTS.includes(slot));
  if (unknown.length > 0) {
    throw new Error(
      `blog-pages: ${join(dir, "page.html")}: unknown slot ` +
        unknown.join(", "),
    );
  }
  if (count("content") !== 1) {
    throw new Error(
      `blog-pages: ${join(dir, "page.html")} must hold {{content}} exactly ` +
        `once, or the post's text would be lost or doubled`,
    );
  }
  if (count("intro") > 1) {
    throw new Error(
      `blog-pages: ${join(dir, "page.html")} must not hold {{intro}} twice, ` +
        `or the start of the post's text would be doubled`,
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
 * @param {string} path a file name or a reference to one
 * @returns {string} the same text for both, whichever of them is URL-encoded
 */
const urlPath = (path) => new URL(`./${path}`, "https://x/").pathname;

/**
 * Fail on a reference to `assets/...` without that file. Compared as text and
 * not on disk: a disk that ignores case would accept a name that the site's
 * host does not find.
 *
 * @param {string} dir
 * @param {string} slug
 * @param {Record<string, string | undefined>} texts by file name
 * @returns {boolean} whether the folder has assets
 */
function checkAssets(dir, slug, texts) {
  const assetsDir = join(dir, "assets");
  const assets = existsSync(assetsDir)
    ? readdirSync(assetsDir, { recursive: true, encoding: "utf8" }).map(
        (name) => urlPath(name.replaceAll("\\", "/")),
      )
    : [];
  const reference = new RegExp(
    `(?<![\\w./-])(?:\\./|/blog/${slug}/)?assets/([^"'()<>,?#]+)`,
    "g",
  );
  for (const [name, text = ""] of Object.entries(texts)) {
    for (const [whole, path = ""] of text.matchAll(reference)) {
      // Up to a quote the name may hold spaces; in a `srcset` one ends it.
      const names = [path, path.split(/\s/)[0] ?? ""].map((candidate) =>
        urlPath(candidate).replace(/\/$/, ""),
      );
      if (!names.some((candidate) => assets.includes(candidate))) {
        throw new Error(
          `blog-pages: ${join(dir, name)} refers to ${whole.trim()}, which ` +
            `is not in ${assetsDir} (upper and lower case count)`,
        );
      }
    }
  }
  return assets.length > 0;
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
    const template = readTemplate(dir);
    const hasScript = existsSync(join(dir, "main.ts"));
    const hasAssets = checkAssets(dir, slug, {
      "page.html": template,
      "style.css": css,
      ...Object.fromEntries(
        [...figures].map(([name, html]) => [`figures/${name}.html`, html]),
      ),
    });
    pages.set(slug, {
      slug,
      dir,
      figures,
      requires,
      template,
      css,
      style,
      hasScript,
      card: hasCard(dir) ? { alt: cardAlt } : undefined,
      designed:
        figures.size > 0 ||
        template !== undefined ||
        css !== undefined ||
        hasScript ||
        hasAssets,
    });
  }
  return pages;
}

/**
 * @param {string} template
 * @returns {boolean} whether it places the start of the text on its own, so
 *   that `{{content}}` is only the rest
 */
export function hasIntroSlot(template) {
  return [...template.matchAll(SLOT_RE)].some((match) => match[1] === "intro");
}

/**
 * Fill a page template. One pass over the TEMPLATE, so a value that itself
 * contains `{{content}}` or a `$&` stays the text it is.
 *
 * @param {string} template checked by {@link loadDesignedPages}
 * @param {Record<string, string>} values one per slot, already escaped
 * @returns {string}
 */
export function fillTemplate(template, values) {
  return template.replace(
    SLOT_RE,
    (_, slot) => /** @type {string} */ (values[slot]),
  );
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
  const { build, createLogger } = await import("vite");
  const base = `/blog/${page.slug}/`;
  const input = join(page.dir, "main.ts");
  // Vite only warns about `new URL("./gone.glb", import.meta.url)` and ships
  // an address that answers 404.
  const customLogger = createLogger("warn");
  const { warnOnce } = customLogger;
  /** @type {string[]} */
  const missing = [];
  customLogger.warnOnce = (message, options) => {
    if (message.includes("doesn't exist at build time")) {
      missing.push(message.trim());
    } else {
      warnOnce(message, options);
    }
  };
  const result = await build({
    configFile: false,
    root: page.dir,
    base,
    publicDir: false,
    customLogger,
    // The licences of the bundled libraries, beside the script.
    plugins: [thirdPartyLicences()],
    build: {
      outDir,
      emptyOutDir: false,
      assetsDir: "",
      // three.js alone is above Vite's default limit of 500 kB.
      chunkSizeWarningLimit: 1000,
      rollupOptions: { input },
    },
  });
  if (missing.length > 0) {
    throw new Error(`blog-pages: ${input}: ${missing.join("; ")}`);
  }
  // One input and no watch mode: a single output with one entry. Lazy imports
  // have chunks of their own; what they share with the entry is in the entry,
  // its styles included.
  const { output } = /** @type {import('vite').Rollup.RollupOutput} */ (result);
  const entry = output.find((file) => file.type === "chunk" && file.isEntry);
  if (entry?.type !== "chunk") {
    throw new Error(`blog-pages: ${input} gave no entry script`);
  }
  return {
    script: base + entry.fileName,
    stylesheets: [...(entry.viteMetadata?.importedCss ?? [])].map(
      (file) => base + file,
    ),
  };
}
