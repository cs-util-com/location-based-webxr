# `report-setting.ts` - the switch for error reports, as a setting

## Purpose

One setting for every app of the site: reports are on unless this browser
holds an "off". Imports nothing, so a page without the error service can use
it. It is not in an app's store: it serves all apps, reporting starts before
any store exists, and another tab's change has to hold here.

## Public API

- `REPORT_SETTING_KEY` - the `localStorage` key `error-reports`; value `off`,
  otherwise absent. Nothing else is stored.
- `reportsAreOn(): boolean` - reads the storage each time. Never throws.
- `setReportsOn(on): boolean` - acts at once, tells workers and listeners, and
  returns whether the choice is kept. An "off" that could not be stored holds
  in this page until it goes. Never throws.
- `onReportsChange(listener): () => void` - a change here or in another tab;
  returns the call that ends it.
- `openReportChannel()`, `ReportChannelMessage` - the channel to the site's
  workers (`report-setting-workers.ts`); undefined where there is none.

## Invariants

- `GpsPlusSlamJs_Landing/src/report-setting.ts` is a copy for the privacy page,
  as that package does not depend on the framework. Change this file first;
  `tests/repo-config/legal-page.test.js` holds the copy to it.

## Example

```ts
if (!setReportsOn(false)) say('Holds only until you leave this page.');
```

## Tests

`report-setting.test.ts`: default, storage content, another tab, refused and
missing storage, listeners.
