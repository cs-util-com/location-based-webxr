# `fixed-report-messages.ts` - reports without the app's own words

## Purpose

For an app whose messages name what its users made. The scrubber removes such
names only inside quotation marks.

## Public API

- `withFixedMessages(event): ErrorEvent` - a copy: a line of the framework's
  logger becomes `[tag] level` and its group `['log', level, tag]`; every other
  message and the text of every error, causes included, becomes
  `FIXED_ERROR_TEXT`; a group of another shape and `logentry` are dropped.
  Error types, stacks and tags stay.
- `FIXED_ERROR_TEXT`.

## Invariants & assumptions

- Pure; the input is unchanged. The scrubber still runs after it.
- The logger's tag and an error's type are taken as code, not as user text.
- The limit (`report-limit.ts`) compares the original texts, so three different
  warnings of one tag send three reports that read the same. The error service
  puts them into one group.

## Example

`startMonitor({ app, prod, fixedMessages: true, noClicks: true })`

## Tests

`fixed-report-messages.test.ts`, `fixed-report-messages.property.test.ts`
(no text survives, whatever the report's shape); through the real SDK in `app-monitor.test.ts`.
