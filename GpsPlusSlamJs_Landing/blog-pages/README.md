# blog-pages

A blog post is a markdown page in the project wiki and is rendered in one
plain layout. A folder here, named like the post's slug, gives that post its
own page: a first screen, figures, a style and a script. **The text stays in
the wiki.** A post without a folder is not affected.

## See it while you build it

```bash
# in GpsPlusSlamJs_Landing/
pnpm run preview:blog --wiki <folder with the wiki's .md files> [--port 5199]
```

Serves the blog from a temporary folder and reloads the browser when the wiki
text, a page folder or a module in `src/` changes. It shows drafts too; the
site build never does. Without `--wiki` it reads `location-based-webxr.wiki`
next to the repository. A mistake in a page folder that is there at the start
ends the command with the message; a later one is shown in the browser.

## What a folder can hold

Everything is optional. A folder with only an `og-card.png` (and its `cardAlt`)
keeps the plain layout and adds the card.

```
blog-pages/why-outdoor-webxr-drifts/
  page.json            options, see below
  page.html            the page around the text
  figures/drift.html   put where the wiki text says <!-- figure: drift -->
  style.css            inlined into the page
  main.ts              the page's script (with its main.ts.md and tests)
  og-card.png          1200 x 630, the picture of a shared link and the index
  assets/              copied as it is, served at assets/...
```

- **`figures/<name>.html`**: an HTML fragment. It appears where the wiki text
  has `<!-- figure: <name> -->` alone on its own line, outside lists and
  quotes. The wiki shows nothing there. Names are lowercase letters, digits
  and single dashes.
- **`page.html`**: the inside of `<main>`, for a first screen above the text
  and an end below it. `{{content}}` is the text with its figures and must be
  there exactly once. With `{{intro}}` in the template, the text before the
  first `##` heading goes there, for example into the first screen, and
  `{{content}}` is the rest. `{{title}}`, `{{description}}`, `{{date}}` and
  `{{tags}}` come from the wiki, escaped for text and quoted attributes.
  Without this file the page has the plain article layout. With it `<main>`
  has the full width: the page sets its own margins (the shared style has
  `class="wrap"`). The site's header and footer always stay.
- **`page.json`**: `{ "style": "add", "requires": ["drift"], "cardAlt": "..." }`
  - `style`: `"add"` (default) puts `style.css` after the shared style,
    `"replace"` leaves the shared style out. Replacing it means styling the
    site header and footer as well.
  - `requires`: figures the page does not work without, see below.
  - `cardAlt`: describes `og-card.png`; the post's title when left out.
- **`main.ts`**: may import three.js, local modules and CSS. Bundled into
  hashed files next to the page and loaded as a module, so the text is
  readable before it runs. Refer to other files with
  `new URL("./assets/x.glb", import.meta.url)`, or by a path relative to the
  page (`assets/x.webp`) in HTML and CSS. A file that is not there fails the
  build in all three; upper and lower case count. An address that a script puts
  together at run time is not checked.
- **Sections**: each `##` heading and what follows it is a
  `<section id="section-<heading>">`, for example `## The short answer` is
  `#section-the-short-answer`. The id changes when the heading is edited in
  the wiki, so a script must work without the section it looks for.

A designed page may load files of this site only, and no inline script runs
(a content security policy in the page enforces both): scripts go into
`main.ts`, media into `assets/`. The policy also blocks WebAssembly, so the
Draco, KTX2 and meshopt decoders do not work: use plain glTF files and WebP, PNG
or JPEG textures.

## When the wiki and the folder disagree

Anyone may be able to edit the wiki, so nothing typed there can break the site
build or bring HTML into a page:

- An unknown, repeated or malformed marker is dropped. In code it stays text.
- A figure without a marker is left out.
- An image from another site in the wiki text does not load on a designed page,
  because of the policy above. Put it into `assets/` and
  show it with a figure, or write `![...](./assets/x.webp)`; the wiki itself
  then shows a broken image.
- **When a figure in `requires` is not placed, the post is published in the
  plain layout,** without this folder's template, style and script. A script
  without its figure would leave a broken page, while the article still reads
  well. The card stays.

Each of these is a `WARNING` line in the build log. A mistake in the folder
itself (an unknown option, a card of the wrong size, a missing asset, a script
that does not compile) fails the build, and `designed-page.test.mjs` before it.
