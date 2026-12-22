import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";

import { BLOG_PAGES_DIR, buildBlog } from "./build-blog.mjs";
import {
  bundlePageScript,
  fillTemplate,
  loadDesignedPages,
} from "./designed-page.mjs";

// Why these tests matter: a page folder is the only way HTML and script get
// into a blog page, and it is combined with text that anyone may be able to
// edit. A mistake in the folder has to fail the build, a mistake in the wiki
// must not, and a post without a folder must not notice any of it.

// Several tests run a real Vite build, which a busy machine can slow down past
// the default limit.
vi.setConfig({ testTimeout: 60_000 });

const ORIGIN = "https://gps.csutil.com";
const packageDir = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** @type {string[]} */
const roots = [];
afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

/** @param {string} [parent] */
const tempRoot = (parent = tmpdir()) => {
  const root = mkdtempSync(join(parent, "blog-page-"));
  roots.push(root);
  return root;
};

/** @param {string} root @param {Record<string, string | Buffer>} files */
const write = (root, files) => {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
};

/** The start of a PNG of this size: all the loader looks at. */
const png = (width, height) => {
  const header = Buffer.from("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
  const size = Buffer.alloc(8);
  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);
  return Buffer.concat([header, size]);
};

const wikiPage = (body, status = "published") =>
  `<!--\nblog-meta\nstatus: ${status}\ndate: 2026-08-20\ndescription: About.\n-->\n# A title\n\n${body}\n`;

/** Build a blog from a wiki and page folders given as file lists. */
const build = async (wiki, pages = {}) => {
  const root = tempRoot();
  write(join(root, "wiki"), wiki);
  write(join(root, "pages"), pages);
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const lines = [];
  const blog = join(root, "out", "blog");
  await buildBlog({
    wikiDir: join(root, "wiki"),
    pagesDir: join(root, "pages"),
    outDir: join(root, "out"),
    origin: ORIGIN,
    log: (line) => lines.push(line),
    warn: (line) => warnings.push(line),
  });
  return {
    blog,
    warnings,
    lines,
    read: (name) => readFileSync(join(blog, name), "utf8"),
  };
};

describe("loadDesignedPages", () => {
  /** @param {Record<string, string | Buffer>} files */
  const load = (files) => {
    const root = tempRoot();
    write(root, files);
    return loadDesignedPages(root);
  };

  it("finds no pages where there is no folder", () => {
    expect(loadDesignedPages(join(tmpdir(), "no-such-folder")).size).toBe(0);
    expect(loadDesignedPages(undefined).size).toBe(0);
  });

  it("defaults to adding its style and requiring nothing", () => {
    const page = load({
      "README.md": "not a page",
      "a-post/figures/one.html": "<figure>1</figure>",
    }).get("a-post");

    expect(page).toMatchObject({
      style: "add",
      requires: [],
      hasScript: false,
      card: undefined,
      template: undefined,
    });
    expect([...page.figures]).toEqual([["one", "<figure>1</figure>"]]);
  });

  // Each of these would otherwise ship a page that is silently broken.
  it.each([
    ["a folder no slug can match", { "A_Post/style.css": "" }, /slug/],
    [
      "a figure no marker can name",
      { "p/figures/My Fig.html": "" },
      /never be placed/,
    ],
    [
      "a required figure that does not exist",
      { "p/page.json": '{"requires":["gone"]}' },
      /figures\/gone\.html/,
    ],
    ["a misspelled option", { "p/page.json": '{"require":[]}' }, /"require"/],
    ["an unknown style mode", { "p/page.json": '{"style":"own"}' }, /"style"/],
    [
      "a replaced style that is missing",
      { "p/page.json": '{"style":"replace"}' },
      /no style\.css/,
    ],
    ["a misspelled slot", { "p/page.html": "{{contents}}" }, /contents/],
    ["a template that loses the text", { "p/page.html": "<p></p>" }, /content/],
    [
      "a template that doubles the text",
      { "p/page.html": "{{content}}{{content}}" },
      /exactly once/,
    ],
    ["a card of the wrong size", { "p/og-card.png": png(1200, 600) }, /630/],
    ["a card that is no PNG", { "p/og-card.png": "GIF89a" }, /not a PNG/],
  ])("refuses %s", (_what, files, message) => {
    expect(() => load(files)).toThrow(message);
  });
});

describe("fillTemplate", () => {
  it("never expands a slot or a pattern that arrives inside a value", () => {
    expect(
      fillTemplate("<h1>{{title}}</h1>{{ content }}", {
        title: "{{content}} $& $1",
        content: "TEXT",
      }),
    ).toBe("<h1>{{content}} $& $1</h1>TEXT");
  });
});

describe("a post with a page folder", () => {
  it("combines the wiki's text with the folder's files", async () => {
    const { read, blog, warnings } = await build(
      { "Post.md": wikiPage("Intro.\n\n<!-- figure: map -->\n\n## Part") },
      {
        "post/figures/map.html": '<canvas id="map"></canvas>',
        "post/page.html":
          '<div class="hero"><h1>{{title}}</h1></div>{{content}}<p>End.</p>',
        "post/style.css": ".hero { min-height: 100vh; }",
        "post/main.ts":
          'import { label } from "./label";\nconst text: string = label;\ndocument.title = text;',
        "post/label.ts": 'export const label = "from-a-local-module";',
        "post/assets/deep/shot.webp": "pixels",
        "post/og-card.png": png(1200, 630),
        "post/page.json": '{"requires":["map"],"cardAlt":"A map"}',
      },
    );
    const html = read("post/index.html");

    expect(html).toContain('<div class="hero"><h1>A title</h1></div>');
    expect(html).toContain('<canvas id="map"></canvas>');
    expect(html).toContain('<section id="section-part">');
    expect(html).toContain("<p>End.</p>");
    expect(html).toContain(".hero { min-height: 100vh; }");
    expect(html).toContain('href="/legal/"');
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain(
      `<meta property="og:image" content="${ORIGIN}/blog/post/og-card.png" />`,
    );
    expect(html).toContain(
      `<meta name="twitter:image" content="${ORIGIN}/blog/post/og-card.png" />`,
    );
    expect(html).toContain('<meta property="og:image:width" content="1200" />');
    expect(html).toContain('<meta property="og:image:height" content="630" />');
    expect(html).toContain('<meta property="og:image:alt" content="A map" />');
    expect(html).toContain('<meta name="twitter:image:alt" content="A map" />');
    expect(read("post/assets/deep/shot.webp")).toBe("pixels");
    expect(existsSync(join(blog, "post/og-card.png"))).toBe(true);

    const script =
      /<script type="module" src="\/blog\/post\/(main-[\w-]+\.js)">/.exec(html);
    expect(script, "a hashed module script").not.toBeNull();
    expect(read(`post/${script[1]}`)).toContain("from-a-local-module");
    expect(read("index.html")).toContain('src="/blog/post/og-card.png"');
    expect(warnings).toEqual([]);
  });

  it("leaves every other post byte for byte as it was", async () => {
    const wiki = {
      "Plain.md": wikiPage(
        "Text.\n\n## Part\n\n<!-- a note -->\n\n```\n<!-- figure: map -->\n```",
      ),
      "Post.md": wikiPage("Text."),
    };
    const without = await build(wiki);
    const withPage = await build(wiki, {
      "post/style.css": "p { color: red; }",
      "post/og-card.png": png(1200, 630),
    });

    expect(withPage.read("plain/index.html")).toBe(
      without.read("plain/index.html"),
    );
    expect(without.read("plain/index.html")).not.toMatch(
      /<section|Content-Security-Policy|og:image:width/,
    );
    expect(withPage.warnings).toEqual([]);
  });

  it("falls back to the plain post, loudly, when a required figure is gone", async () => {
    // Someone deleted the marker in the wiki. A page whose script looks for
    // that figure would be broken; the article itself is still fine.
    const wiki = { "Post.md": wikiPage("Text without a marker.") };
    const plain = await build(wiki);
    const { read, blog, warnings } = await build(wiki, {
      "post/figures/map.html": "<canvas></canvas>",
      "post/page.html": "<div class='hero'></div>{{content}}",
      "post/style.css": ".hero { color: red; }",
      "post/main.ts": "document.title = 'x';",
      "post/page.json": '{"requires":["map"]}',
    });

    expect(read("post/index.html")).toBe(plain.read("post/index.html"));
    expect(readdirSync(join(blog, "post"))).toEqual(["index.html"]);
    expect(warnings.join("\n")).toMatch(/"post".*REQUIRED FIGURE.*map/);
  });

  it("keeps its card in the fallback, which does not depend on the text", async () => {
    const { read } = await build(
      { "Post.md": wikiPage("Text.") },
      {
        "post/figures/map.html": "<canvas></canvas>",
        "post/og-card.png": png(1200, 630),
        "post/page.json": '{"requires":["map"]}',
      },
    );

    expect(read("post/index.html")).toContain("/blog/post/og-card.png");
    // Without a `cardAlt` the title describes the picture.
    expect(read("post/index.html")).toContain(
      '<meta property="og:image:alt" content="A title" />',
    );
  });

  it("reports a marker in a post that has no page folder", async () => {
    const { warnings } = await build({
      "Post.md": wikiPage("<!-- figure: map -->"),
    });

    expect(warnings.join("\n")).toMatch(/"post".*figure: map/);
  });

  it("writes nothing for a draft, and says that its folder is unused", async () => {
    // The folder is public in the repository before the post is published, but
    // the site must not serve any of it.
    const { blog, lines } = await build(
      { "Post.md": wikiPage("x", "draft"), "Other.md": wikiPage("x") },
      {
        "post/og-card.png": png(1200, 630),
        "post/assets/a.webp": "pixels",
      },
    );

    expect(existsSync(join(blog, "post"))).toBe(false);
    expect(lines.join("\n")).toMatch(/unused.*blog-pages\/post/);
  });
});

describe("bundlePageScript", () => {
  it("bundles three.js and links the styles a script imports", async () => {
    // Inside the package, so that the bare import resolves as it does for a
    // real folder in blog-pages/.
    const parent = join(packageDir, "node_modules", ".tmp");
    mkdirSync(parent, { recursive: true });
    const root = tempRoot(parent);
    write(root, {
      "post/main.ts":
        'import { Vector3 } from "three";\nimport "./extra.css";\ndocument.title = String(new Vector3(1, 2, 3).length());',
      "post/extra.css": ".extra { color: red; }",
    });
    const page = loadDesignedPages(root).get("post");
    const outDir = join(root, "out");

    const { script, stylesheets } = await bundlePageScript(page, outDir);

    const code = readFileSync(
      join(outDir, script.replace("/blog/post/", "")),
      "utf8",
    );
    expect(code).not.toMatch(/from\s*["']three["']/);
    expect(stylesheets).toHaveLength(1);
    expect(stylesheets[0]).toMatch(/^\/blog\/post\/[\w-]+\.css$/);
  });
});

describe("the page folders of this repository", () => {
  // The site build reads them on the deploy host; a broken one should be found
  // before that.
  it("load and bundle", async () => {
    const outDir = tempRoot();
    const pages = [...loadDesignedPages(BLOG_PAGES_DIR).values()];
    for (const page of pages.filter((p) => p.hasScript)) {
      await bundlePageScript(page, join(outDir, page.slug));
    }

    expect(existsSync(BLOG_PAGES_DIR)).toBe(true);
  });
});
