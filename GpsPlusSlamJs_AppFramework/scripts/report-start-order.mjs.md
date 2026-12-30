# report-start-order.mjs

## Purpose

Test-only: tells what a built page runs before its error reports have started.
`import "./monitor-start"` stands first in every entry, but the browser runs
whole chunks, and shared code lies in chunks of its own. Only the built bundle
shows whether an error in such a chunk is still reported. One copy for the
bundle tests of the apps; not published.

## Public API

- `builtChunks(result)` - the chunks of what Vite's `build` resolves with (use
  `write: false`), module ids with forward slashes.
- `reportStartOf(chunks, page) -> { starts, foreign }` - read from the chunk
  the entry imports first and all it loads: the `monitor-start` modules, and
  every module that is not the reports' own. Right is one start and nothing
  foreign. A page that is not in the build, or imports nothing first, has no
  start.

## Invariants

- The list of the reports' own modules follows the chunks that
  `sentry-vite-plugins.mjs` makes. A module `app-monitor.ts` starts to import
  that also others load shows up as foreign: name it in both.

## Tests

`src/app-bundle.test.ts` of the Tour Viewer, `src/report-start.test.ts` of the
Recorder and the map demo.
