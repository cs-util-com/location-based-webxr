# `index.html` — starter app shell

- **Purpose:** Static shell Vite serves. Hosts the AR mount point and the
  overlay UI the glue (`src/main.ts`) drives.
- **Structure:**
  - `#app` — full-screen container `initAR` mounts the WebXR canvas into.
  - `#overlay` — pointer-passthrough layer holding three panels:
    - `#guidance` (top) — onboarding meter: `#guidance-title`,
      `#guidance-bar` / `#guidance-bar-fill`, `#guidance-percent`,
      `#guidance-hint`.
    - `#start-screen` (centre) — intro + `#start-button` (user gesture to
      start AR) + `#capability-message` (E1 fallback).
    - `#placement` (bottom) — `#banner`, `#error`, `#place-button`,
      `#copy-link-button` (the reload hint went with DEC-L2-10).
- **Head:** the search and link-preview tags: a title that says what the page does for a visitor, one meta description (held to 50 to 200 characters), a canonical link to `https://gps.csutil.com/starter/`, and Open Graph `og:type`, `og:title`, `og:description`, `og:image` (the landing's `/og-card.png` by its absolute URL) plus `twitter:card`. No `og:url`: a link preview treats it as the address it links to, and a shared `/starter/?show=...` link must keep its query. `tests/repo-config/site-search-metadata.test.js` checks them for every page the site build ships.
- **Legal link:** the start panel ends with a `.hint` link to the
  site-wide legal notice and privacy page (`/legal/`,
  `data-testid="legal-link"`), required of every app by
  `tests/repo-config/legal-page.test.js`.
- **Invariants & assumptions:** every element `main.ts` reads is present by
  `id`; `main.ts` throws on a missing id. `data-testid` attributes mirror the
  ids for future e2e selectors. AR/guidance/placement panels start `hidden`
  and are revealed after the AR session boots.
- **Switch:** beside the legal link, `data-report-switch` takes the checkbox
  "Send error reports" (`src/monitor-start.ts`).
- **Tests:** no unit test (static markup); the view-model → DOM mapping logic
  is covered by `guidance-view.test.ts` / `placement-view.test.ts`.
- **See also:** [src/main.ts.md](src/main.ts.md).
