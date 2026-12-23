import { describe, expect, it } from "vitest";

import {
  externalImages,
  renderDesignedContent,
  renderPost,
} from "./render.mjs";

// Why these tests matter: this is the one place where trusted HTML from the
// repository meets text that anyone may be able to edit in the wiki. They are
// written as attacks: the wiki may choose WHICH existing figure stands WHERE,
// and nothing else.

const MAP = '<figure id="map"><script>"$&"</script></figure>';

/**
 * @param {string} body
 * @param {{ figures?: [string, string][], requires?: string[] }} [page]
 */
const render = (body, { figures = [["map", MAP]], requires = [] } = {}) => {
  /** @type {string[]} */
  const warnings = [];
  const content = renderDesignedContent(
    { slug: "a-post", body },
    { figures: new Map(figures), requires },
    (line) => warnings.push(line),
  );
  const html = content && content.intro + content.sections;
  return { content, html, warnings };
};

describe("figure markers", () => {
  it("puts the fragment, unchanged, where the marker stands", () => {
    const { html, warnings } = render(
      "Before.\n\n<!-- figure: map -->\n\nAfter.",
    );

    expect(html).toBe(`<p>Before.</p>\n${MAP}\n<p>After.</p>\n`);
    expect(warnings).toEqual([]);
  });

  it("accepts a marker directly between two lines of text", () => {
    const { html } = render("Before.\n<!--figure:map-->\nAfter.");

    expect(html).toBe(`<p>Before.</p>\n${MAP}\n<p>After.</p>\n`);
  });

  it.each([
    ["a path out of the folder", "<!-- figure: ../../secret -->"],
    ["a path into the folder", "<!-- figure: figures/map -->"],
    ["a Windows path", "<!-- figure: ..\\map -->"],
    ["a file name", "<!-- figure: map.html -->"],
    ["an encoded path", "<!-- figure: %2e%2e%2fmap -->"],
    ["an unknown name", "<!-- figure: mop -->"],
    ["a name every object has", "<!-- figure: constructor -->"],
    ["no name", "<!-- figure: -->"],
    ["two names", "<!-- figure: map map -->"],
    ["another case", "<!-- Figure: MAP -->"],
    ["a missing colon", "<!-- figure map -->"],
    ["HTML behind the marker", "<!-- figure: map --><img src=x onerror=a()>"],
    ["HTML inside the marker", "<!-- figure: map <script>a()</script> -->"],
    ["a marker in a sentence", "Text <!-- figure: map --> text."],
    ["a marker in a list", "- <!-- figure: map -->"],
    ["a marker in a quote", "> <!-- figure: map -->"],
  ])("drops and reports %s", (_what, marker) => {
    const { html, warnings } = render(`${marker}\n\nAfter.`);

    expect(html).toContain("After.");
    expect(html).not.toMatch(/<!--|figure|script|onerror|secret/i);
    expect(warnings.filter((line) => line.includes("dropped"))).toHaveLength(1);
  });

  it("does not let a marker forge lines of the build log", () => {
    const { warnings } = render("<!-- figure: x\n::error::forged\u001b[2J -->");

    expect(warnings[0]).toContain("dropped");
    expect(warnings.join("")).not.toContain("\n");
    expect(warnings.join("")).not.toContain("\u001b");
  });

  it.each([
    ["a fence", "```html\n<!-- figure: map -->\n```"],
    ["an indented block", "Text:\n\n    <!-- figure: map -->"],
    ["inline code", "Write `<!-- figure: map -->`."],
  ])("shows a marker in %s as text", (_what, body) => {
    const { html, warnings } = render(body);

    expect(html).toContain("&lt;!-- figure: map --&gt;");
    expect(html).not.toContain("<figure");
    expect(warnings.filter((line) => line.includes("dropped"))).toEqual([]);
  });

  it("places a figure once, since its ids and its script expect one", () => {
    const { html, warnings } = render(
      "<!-- figure: map -->\n<!-- figure: map -->",
    );

    expect(html.split("<figure")).toHaveLength(2);
    expect(warnings.join("\n")).toMatch(/second/);
  });

  it("reports a figure that the text never places", () => {
    expect(render("Text.").warnings.join("\n")).toMatch(/"map".*no marker/);
  });

  it("gives up only when a REQUIRED figure is missing", () => {
    expect(render("Text.").html).not.toBeNull();
    expect(render("Text.", { requires: ["map"] }).html).toBeNull();
    expect(
      render("<!-- figure: map -->", { requires: ["map"] }).html,
    ).not.toBeNull();
  });
});

describe("the wiki text around the figures", () => {
  it("still loses raw HTML and unsafe links", () => {
    const { html } = render(
      '<script>a()</script>\n\nx <b onclick="a()">y</b> [z](javascript:a())\n\n## <img src=x onerror=a()>Part',
    );

    expect(html).not.toMatch(/<script|onclick|javascript:|onerror|<img/);
    expect(html).toContain("Part");
  });

  it("cannot use a slot of the page template, nor leave its place in it", () => {
    const hostile = (name) => `{{content}}"><i id='${name}'>&`;
    const escaped = (name) =>
      `{{content}}&quot;&gt;&lt;i id=&#39;${name}&#39;&gt;&amp;`;
    const html = renderPost(
      {
        slug: "a-post",
        title: hostile("title"),
        status: "published",
        date: hostile("date"),
        description: hostile("description"),
        tags: [hostile("tag"), "b"],
        body: "",
      },
      {
        origin: "https://gps.csutil.com",
        design: {
          content: { intro: "", sections: "<p>{{title}}</p>" },
          template: "[{{title}}|{{description}}|{{date}}|{{tags}}|{{content}}]",
          style: "add",
        },
      },
    );

    const slots = ["title", "description", "date", "tag"].map(escaped);
    expect(html).toContain(`[${slots.join("|")} · b|<p>{{title}}</p>]`);
  });
});

describe("externalImages", () => {
  // The policy of a designed page blocks these without a word on the page.
  const PAGE = "https://gps.csutil.com/blog/a-post/";

  it.each([
    ["another site", "https://img.example/a.png"],
    ["another site without a scheme", "//img.example/a.png"],
    ["another site behind a backslash", "/\\\\img.example/a.png"],
    ["this site without TLS", "http://gps.csutil.com/a.png"],
    ["an address no browser can read", "https://[/a.png"],
  ])("finds an image from %s", (_what, url) => {
    expect(externalImages(`Text.\n\n- a ![x](${url})`, PAGE)).toHaveLength(1);
  });

  it("finds an image given by reference", () => {
    expect(
      externalImages("![x][ref]\n\n[ref]: https://img.example/a.png", PAGE),
    ).toEqual(["https://img.example/a.png"]);
  });

  it.each([
    ["an image of this site", "![x](/a.png) ![x](./assets/a.png)"],
    ["its full address", "![x](https://gps.csutil.com/a.png)"],
    ["a link", "[x](https://img.example/a.png)"],
    ["code", "`![x](https://img.example/a.png)`"],
    ["an address that is dropped anyway", "![x](javascript:a())"],
  ])("leaves out %s", (_what, body) => {
    expect(externalImages(body, PAGE)).toEqual([]);
  });
});

describe("sections", () => {
  it("wraps each ## heading with what follows it", () => {
    const { html } = render(
      "Intro.\n\n## One & `two`\n\n### Sub\n\n<!-- figure: map -->\n\n## [Three](https://x.example)\n\nEnd.",
    );

    expect(html).toBe(
      "<p>Intro.</p>\n" +
        '<section id="section-one-two">\n' +
        "<h2>One &amp; <code>two</code></h2>\n<h3>Sub</h3>\n" +
        `${MAP}\n` +
        "</section>\n" +
        '<section id="section-three">\n' +
        '<h2><a href="https://x.example">Three</a></h2>\n<p>End.</p>\n' +
        "</section>\n",
    );
  });

  // A first screen holds the start of the text, wrapped in its own element.
  it("keeps what stands before the first ## heading apart", () => {
    expect(
      render("Intro.\n\n<!-- figure: map -->\n\n## One\n\n## Two").content,
    ).toEqual({
      intro: `<p>Intro.</p>\n${MAP}\n`,
      sections:
        '<section id="section-one">\n<h2>One</h2>\n</section>\n' +
        '<section id="section-two">\n<h2>Two</h2>\n</section>\n',
    });
    expect(render("Only text.").content).toEqual({
      intro: "<p>Only text.</p>\n",
      sections: "",
    });
  });

  it("gives every section its own id, whatever the headings are", () => {
    const { html } = render("## A\n\n## A 2\n\n## A\n\n## \u4f60\n\n## !?");

    expect([...html.matchAll(/id="([^"]*)"/g)].map((m) => m[1])).toEqual([
      "section-a",
      "section-a-2",
      "section-a-3",
      "section-untitled",
      "section-untitled-2",
    ]);
  });
});

describe("the style of a designed page", () => {
  /** @param {'add' | 'replace'} style */
  const page = (style) =>
    renderPost(
      {
        slug: "a-post",
        title: "T",
        status: "published",
        date: "2026-08-20",
        description: "d",
        tags: [],
        body: "",
      },
      {
        origin: "https://gps.csutil.com",
        design: {
          content: { intro: "", sections: "" },
          css: ".own { color: red; }",
          style,
        },
      },
    );

  it("follows the shared style, or takes its place", () => {
    expect(page("add")).toMatch(/header\.site[\s\S]*\.own/);
    expect(page("replace")).toContain(".own");
    expect(page("replace")).not.toContain("header.site {");
  });

  it("limits every request to this site", () => {
    // The privacy page says that the blog contacts no other service.
    const policy = /Content-Security-Policy" content="([^"]*)"/.exec(
      page("add"),
    )?.[1];

    const directives = Object.fromEntries(
      policy.split("; ").map((directive) => {
        const [name, ...sources] = directive.split(" ");
        return [name, sources.join(" ")];
      }),
    );
    // Exact: one source less breaks pages, one more breaks the promise. Without
    // a `script-src`, scripts fall under `default-src`: no inline ones, no eval.
    expect(directives).toEqual({
      "default-src": "'self'",
      "style-src": "'self' 'unsafe-inline'",
      "img-src": "'self' data: blob:",
      "media-src": "'self' data: blob:",
      "font-src": "'self' data:",
      "connect-src": "'self' data: blob:",
      "worker-src": "'self' blob:",
      "object-src": "'none'",
      "base-uri": "'none'",
    });
  });
});
