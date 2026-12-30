# `app-monitor.ts` - the one start of error reports

## Purpose

Decides who sends error reports, when, and how many, for every app of the
site and its workers. What a report may hold is `sentry-options.ts`; the
switch is `report-setting.ts`. The privacy page (`/legal/#privacy-reports`)
describes both and changes with them.

Deep import only (`gps-plus-slam-app-framework/utils/app-monitor`): it starts
a third-party SDK.

## Public API

- `startMonitor(start): boolean` - starts a page's reports and says whether
  they run now. Never throws; a failed start is logged.
  - `app`: the `app` tag. `prod`: pass `import.meta.env.PROD`.
  - `profile?`: a function that gives the SDK's options; default
    `strictSentryOptions(app)`. The Recorder hands in `sentryOptions`. It is
    handed in so that no other page downloads the code for timings (20 kB).
  - `release?`: the full commit; default what the build wrote in
    (`scripts/sentry-vite-plugins.mjs`).
  - `hosts?`: live hosts of an app that is served elsewhere, exact names.
  - `fixedMessages?`: send no text the app wrote
    (`fixed-report-messages.ts`), and no log line among the steps.
  - `noClicks?`: note no click and no key.
  - `search?`: the query, read for `?sentry-test`; default `location.search`.
- `startWorkerMonitor({ app, prod, ... }): boolean` - the same inside a
  worker, with the tag `thread: worker`. It neither waits nor throws.
- `workerReportName(): 'reports-on' | 'reports-off'` - the `name` a page gives
  a worker that calls `startWorkerMonitor`.

- `reportWorkerErrors(worker): worker` - around `new Worker(...)`, for a worker
  that calls `forwardWorkerErrors` (`worker-errors.ts`) instead of reporting by
  itself. Its errors and rejections are sent once each under the page's name,
  with the worker's stack and the tag `thread: worker`.

## Invariants

- **A page sends only** in a production build, on our live hosts, our branch
  previews or a host the app names, in a browser no program drives
  (`navigator.webdriver`), with the switch on. Anywhere else the SDK is never
  started. A build served on this machine sends nothing.
- **The gate stands in the transport,** asked for every envelope. Buffered
  numbers and the SDK's counts of dropped events pass none of its hooks;
  the counts are off as well (`sendClientReports`).
- **Off** stops the page at once, holds after a reload, and works from another
  tab. **On** starts a page that was opened while off. No step is noted while
  off, in a page or in a worker.
- **Limit:** `report-limit.ts`, per page load, and per worker on its own.
- **A worker** can read neither the switch nor `navigator.webdriver`, so its
  name tells it. It asks the page once more before it sends the first report,
  because the name is as old as the request for its file. A worker named
  `reports-off` stays silent until it is made anew. Without
  `BroadcastChannel` it could not be switched off and does not start.
- An uncaught error in a reporting worker arrives twice, from the worker with
  its stack and from the page without: suppressing one would hide the event
  from the app.

- **A forwarded error** arrives once: the page's copy, which has no stack, is
  kept back only after the error itself came over. A worker that fails before
  it can forward, or does not load, is still reported by that copy. The app's
  handlers never see the messages, and its `error` handler works as before.

## Example

`monitor-start.ts`, the FIRST import of a page's entry. Imports run in order,
so an error in any later module is reported:

```ts
import { startMonitor } from 'gps-plus-slam-app-framework/utils/app-monitor';
import { mountReportSwitches } from 'gps-plus-slam-app-framework/utils/report-switch';

startMonitor({ app: 'osm-demo', prod: import.meta.env.PROD });
mountReportSwitches();
```

In a build, shared chunks run before the entry: the app's Vite config needs
`sentrySourceMapPlugins`, which puts the start into chunks that come first. A
file that does not load at all is not reported.

## Tests

- `app-monitor.test.ts` - with the real SDK and a counted `fetch`: every rule
  above, the test flag, the worker's start, a worker's forwarded errors.
- `GpsPlusSlamJs_TourViewer/src/app-bundle.test.ts` - the built pages run
  their own start first, and no other page's.
