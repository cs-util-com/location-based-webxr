# progress-throttle.ts

## Purpose

The one throttle for zip build progress. A build reports once per file, and
every report would be a store dispatch and a re-render: the summary's label,
or on the setup screen a rebuilt recovery row that loses the focused button.
Both zip builds (`packaging-job.ts` after Stop, `unfinished-sheet-actions.ts`
from the setup screen's unfinished-zips sheet) report through it.

## Public API

- `PROGRESS_INTERVAL_MS` (200): the default interval.
- `throttleProgress(report, { now?, intervalMs? })`: returns an
  `onProgress` callback that calls `report` for the first report, then at
  most once per `intervalMs`, and always for the last file
  (`filesDone >= filesTotal`). `now` and `intervalMs` are for tests.

## Invariants

- The final report always passes, so a count never stops short of the total.
- Two passed reports that are not the final one are at least `intervalMs`
  apart.
- Each returned callback has its own clock state; one build never throttles
  another.

## Example

```ts
const onProgress = throttleProgress(({ filesDone, filesTotal }) =>
  dispatch(packagingProgressed({ filesDone, filesTotal }))
);
await build(onProgress);
```

## Tests

- `progress-throttle.test.ts`: first report, spacing, the last file inside
  the interval, the 200 ms default.
- `progress-throttle.property.test.ts`: for any report times and interval,
  the last file passes, passed counts rise, non-final reports are spaced.
