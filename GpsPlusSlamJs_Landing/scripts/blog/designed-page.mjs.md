# `designed-page.mjs`

**Purpose:** read, check and bundle the page folders in `blog-pages/`, which
give a single blog post its own design. What a folder holds is described once,
in [`blog-pages/README.md`](../../blog-pages/README.md).

## Public API

- `loadDesignedPages(pagesDir: string | undefined): Map<slug, DesignedPage>`:
  every page folder. An absent directory gives an empty map; files beside the
  folders are ignored. **Throws**, naming the file, on a folder or figure name
  that no slug or marker can match, an unknown key or a wrong value in
  `page.json`, a required figure without a file, an unknown slot or not exactly
  one `{{content}}` in `page.html`, `"replace"` without a `style.css`, and a
  card that is not a 1200 x 630 PNG.
- `fillTemplate(template, values): string`: fills the `{{slots}}`. The caller
  escapes the values.
- `bundlePageScript(page, outDir): Promise<{ script, stylesheets }>`: bundles
  `main.ts` with Vite into hashed files directly in `outDir` and returns their
  root-absolute URLs. **Rejects** when the script does not compile. It does not
  type-check; the package's `typecheck` stage covers `blog-pages/`.

## Invariants & assumptions

- **A folder is trusted, the wiki is not.** So a mistake here fails the build
  (it is a bug in a reviewed commit), while a mistake in the wiki never does.
- `figures` is a `Map` filled from the directory listing. A name from the wiki
  is only ever a key into it, never part of a path, and no inherited property
  such as `constructor` can answer.
- Template values are filled in one pass with a function, so `{{content}}` or
  `$&` inside a wiki title stays text.
- Vite is imported on the first bundle only, and never reads the package's
  `vite.config.ts`, which describes the landing page.

## Examples

```js
const page = loadDesignedPages("blog-pages").get("why-outdoor-webxr-drifts");
const { script } = await bundlePageScript(page, "dist-site/blog/" + page.slug);
// → "/blog/why-outdoor-webxr-drifts/main-BKx1a2b3.js"
```

## Tests

`designed-page.test.mjs`: each refusal above, the template filling, a whole
page built from every kind of file, other posts unchanged byte for byte, the
fallback, nothing written for a draft, a three.js bundle, and that the
repository's own page folders load and bundle.
