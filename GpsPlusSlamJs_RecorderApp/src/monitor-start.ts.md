# `monitor-start.ts` - the start of this page's error reports

## Purpose

The first import of the page's entry, so that an error in any later module is reported.
It also fills the page's switch for error reports.
The Recorder has a profile of its own: names in log lines stay, and one page
load in ten sends its timings (`utils/sentry-options.ts.md`).

## Public API

None; importing it starts the reports under the app name `recorder`.

## Invariants

- Nothing may be imported before it, and it imports only the framework's
  report modules (a build puts them into chunks that run first).
- It never throws and sends nothing outside a production build or while the switch is off: the framework's `utils/app-monitor.ts.md`.

## Tests

The framework's `app-monitor.test.ts`; `tests/repo-config/legal-page.test.js`
holds the privacy page to every app name started.
