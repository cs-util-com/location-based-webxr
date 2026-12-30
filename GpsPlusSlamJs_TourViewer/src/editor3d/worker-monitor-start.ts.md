# `worker-monitor-start.ts` - the start of this worker's error reports

## Purpose

The first import of the worker, so that an error in any later module is reported.

## Public API

None; importing it starts the reports under the app name `tour-editor`.

## Invariants

- Nothing may be imported before it, and it imports only the framework's
  report modules.
- It never throws, never waits, and sends nothing unless the page named the worker `reports-on`: the framework's `utils/app-monitor.ts.md`.

## Tests

The framework's `app-monitor.test.ts`; `tests/repo-config/legal-page.test.js`
holds the privacy page to every app name started.
