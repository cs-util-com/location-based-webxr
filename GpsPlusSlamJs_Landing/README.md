# GpsPlusSlamJs_Landing

The root landing page of <https://gps.csutil.com>: a three.js + anime.js
scroll-story that explains the Location-based WebXR framework to
non-technical decision makers, and routes builders to the live demo apps
(`/starter/`, `/qr-demo/`, `/physics/`, `/wayfinding/`, `/osm/`,
`/tour/edit?start=example`, `/tour/`, `/minimal/`, `/tour/splat/`,
`/recorder/`).

## Development

```bash
pnpm install        # from the repo root
pnpm dev            # from this directory — serves on http://localhost:5182
pnpm test           # test:core (format/lint/lint:css/check:all/typecheck/unit) + e2e
pnpm run test:e2e   # Playwright smoke suite only
pnpm run preview:blog --wiki <dir>   # the blog, drafts included, with reload
```

Single test file: `pnpm run test:unit src/scroll-story.test.ts`. Never call
`vitest` or `playwright` directly.

## Architecture

- `index.html` — all chapter copy as real DOM text (SEO / accessibility /
  no-WebGL floor). Inline CSS with dual light/dark custom-property palettes;
  a tiny inline script applies the persisted theme before first paint.
- `src/chapters.ts` — single source of truth for chapter ids/order.
- `src/` modules (each with a `*.md` sidecar) implement the scroll state
  machine, theme controller, capability tiers, and the three.js scene +
  anime.js timelines.
- `legal/index.html`: the site-wide legal notice and privacy page, a
  second Vite entry served at `/legal/`.
- `scripts/blog/`: renders the project wiki into `/blog/`
  (`build-blog.mjs.md`). The wiki's text is untrusted: raw HTML is dropped.
- `blog-pages/<slug>/`: a blog post's own page (first screen, figures, style,
  script, social card) around the text from the wiki; the folder contract is
  in [`blog-pages/README.md`](blog-pages/README.md). A post without a folder
  has the plain layout.
- `public/`: files served at the site root as they are: `og-card.png`
  (the social card), `robots.txt` (allows every crawler and names both
  sitemaps, the site's `/sitemap.xml` and the blog's `/blog/sitemap.xml`),
  `llms.txt` (a short Markdown summary of the project with a link to every
  app, the blog, the repository, the npm package and the licence, in the
  llms.txt format) and `favicon.ico` (the inline red-circle icon drawn at
  16, 32 and 48 px, for crawlers and browsers that ask the root for it).

The production build is orchestrated by `scripts/build-site.mjs` (repo
root), which builds this app at base `/` into `dist-site/` alongside the
demo apps and writes the site sitemap from the pages it built.

## Findable by search engines and AI crawlers

Every page the site build ships (this landing, `/legal/` and each app)
carries a title that says what it does for a visitor, one meta
description, a canonical link to its `https://gps.csutil.com/...` address
and the Open Graph tags of a link preview;
`tests/repo-config/site-search-metadata.test.js` checks that for every
page the build script names, and checks the three crawler files above.
The landing page also carries one schema.org `SoftwareSourceCode` block
(`application/ld+json`). The look-dev pages are deployed for phone
previews only and say `noindex`. A new app needs its head tags and a
line in `public/llms.txt`; the sitemap lists it by itself.
