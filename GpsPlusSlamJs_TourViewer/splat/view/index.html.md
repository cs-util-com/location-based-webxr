# `splat/view/index.html` - walk a saved walk again

## Purpose

The splat viewer page, at `/splat/view/`: opens a file one of the splat
pages saved, or a walk the older one hands over, and walks through it. The page
logic is in `src/splat-viewer/` (`viewer-main.ts`, `viewer-page.ts`).

It is a Vite build entry (`vite.config.ts`). Both pages that make a splat link to it, and
it links to `/splat/`.

## Head

- A Content-Security-Policy meta with what the splat renderer needs:
  `'wasm-unsafe-eval'` in `script-src` and `worker-src blob:`
  (`src/splat-view/splat-layer.ts.md`, "Under a content security policy").
  Everything else is this site only, so what a person opens stays on their
  device; `connect-src` also allows the host that takes the error reports.
- `viewport-fit=cover`: the picture goes under a phone's rounded corners, the
  controls keep out of them (`env(safe-area-inset-*)` in `viewer.css`).
- `robots: noindex` (the page is empty without a file, and in no sitemap), `color-scheme: dark light`, an empty icon (no favicon
  request).

## Privacy link

A fixed link to `/legal/#privacy-splat` in the static markup, so that it is there
without the script. It is hidden while a walk is shown (`data-phase="view"`).

The switch "Send error reports" stands beside it, filled by the page's
`monitor-start.ts`.

## Tests

`playwright-tests/splat-viewer.spec.js` opens the page under this policy, and
once with the workers forbidden.
