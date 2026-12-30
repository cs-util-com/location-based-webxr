# `report-setting-workers.ts` - the switch for error reports in workers

## Purpose

A worker has no `localStorage`. The page answers it over a `BroadcastChannel`,
and it hears every change of `report-setting.ts`.

## Public API

- `answerWorkers()` - answers this site's workers from now on; a second call
  does nothing. Without `BroadcastChannel` neither does the first.
- `followReportSetting()` - for a worker: `{ isOn, settled }`, or undefined
  without `BroadcastChannel`. Nothing may be sent before `settled`, the page's
  first word. If several tabs answer, one "off" counts.

## Example

```ts
const setting = followReportSetting();
await setting?.settled;
```

## Tests

`report-setting-workers.test.ts`: a running worker, an "off" while its file
loads, no channel.
