# `monitor-start.ts` - the start of this page's error reports

## Purpose

The first import of the page's entry, so that an error in any later module is
reported.
It also fills the page's switch for error reports.

## Public API

None; importing it starts the reports under the app name `splat-viewer`.

## Invariants

- Nothing may be imported before it, and it imports only the framework's
  report modules (a build puts them into chunks that run first).
- The page's content policy has to allow the error service's host in
  `connect-src` (`tests/repo-config/build-site-wiring.test.js`).
- It never throws and sends nothing outside a production build, on a host that is
  not the site's own, or while the switch is off: the framework's
  `utils/app-monitor.ts.md`.

## Tests

The framework's `app-monitor.test.ts`;
`tests/repo-config/visitor-pages-report.test.js` (the page starts it) and
`tests/repo-config/legal-page.test.js` (the privacy page names it).
