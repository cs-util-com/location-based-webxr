# `monitor-start.ts` - the start of this page's error reports

## Purpose

Loaded by `main.ts` after the page's `load` event, because the start page lives
from loading fast (about 33 kB, gzip). An error before that is not reported.
It also fills the page's switch for error reports.

## Public API

None; importing it starts the reports under the app name `start-page`.

## Invariants

- **From the framework's source, by relative path.** The start page depends on
  no package of the workspace and is built before the framework. CI runs this
  package on a framework change by a served edge (`scripts/ci/affected.mjs`),
  and the files are listed in `tsconfig.app.json` and `tsconfig.vitest.json`:
  one that `app-monitor.ts` newly imports has to be added there.
- It mounts the framework's switch, not this package's copy, so that the switch
  and the reports share one setting.
- It never throws and sends nothing outside a production build, on a host that is
  not the site's own, or while the switch is off: the framework's
  `utils/app-monitor.ts.md`.

## Tests

The framework's `app-monitor.test.ts`;
`tests/repo-config/visitor-pages-report.test.js` (the page starts it) and
`tests/repo-config/legal-page.test.js` (the privacy page names it).
