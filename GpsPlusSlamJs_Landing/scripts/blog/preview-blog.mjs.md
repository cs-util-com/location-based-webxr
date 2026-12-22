# `preview-blog.mjs`

**Purpose:** show the blog, drafts included, on this machine while a post or
its page folder is being worked on.

## Public API

- CLI: `pnpm run preview:blog [--wiki <dir>] [--port <n>]`. `--wiki` defaults
  to `location-based-webxr.wiki` beside the repository, the port to 5199 or the
  next free one. An unknown flag is an error. Ctrl+C ends it.
- `startPreview({ wikiDir, pagesDir, port?, log? }): Promise<{ url, close }>`.
  **Rejects** when the first build fails. A later failure is logged and shown
  in the browser, and the last good build stays served.

## Invariants & assumptions

- **Drafts are shown by this file alone.** It passes `buildBlog` a function
  that marks every page as published; the site build's command line cannot set
  one. The output goes to a temporary folder that `close` removes, and there is
  no option to write it anywhere else.
- Every wiki page with a URL appears, also one without a `blog-meta` block.
- It watches the wiki folder, `blog-pages/` and `src/` (page scripts may import
  the landing page's modules). Changes during a build lead to one more build.
- A rebuild writes over the last one, so a file deleted from a page folder stays
  served until the preview is restarted.
- The files are the ones the site build writes. The server is Vite's dev
  server, which adds its reload client to each page.

## Examples

```bash
pnpm run preview:blog --wiki ../../location-based-webxr.wiki
```

## Tests

`preview-blog.test.mjs`: a running preview serves a draft and follows a change
of the wiki text and of a figure; the site build's command line withholds the
same draft whatever flags it is given.
