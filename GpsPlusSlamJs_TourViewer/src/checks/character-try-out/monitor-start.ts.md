# `monitor-start.ts` - the start of this page's error reports

## Purpose

The first import of the page's entry, so that an error in any later module is reported.
The page has no privacy link, so its switch is the one on the privacy page.

## Public API

None; importing it starts the reports under the app name `character-try-out`.

## Invariants

- Nothing may be imported before it, and it imports only the framework's
  report modules (a build puts them into chunks that run first).
- It never throws and sends nothing outside a production build or while the switch is off: the framework's `utils/app-monitor.ts.md`.

## Tests

The framework's `app-monitor.test.ts`; `tests/repo-config/legal-page.test.js`
holds the privacy page to every app name started.
