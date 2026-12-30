# `report-limit.ts` - how many error reports one page load sends

## Purpose

The error service takes 5,000 reports a month from all apps together. A fault
in a frame loop must not use them up.

## Public API

- `createReportLimit(): (event) => boolean` - whether this report may go;
  asking uses up its place. One limit per page load or worker.
- `MAX_REPORTS` = 10, `MAX_LOGGED_REPORTS` = 5.

## Invariants

- The same report goes once. Its key is the `fingerprint` if there is one (the
  logger's groups), else type, text and top frame of the error itself, not of
  its causes. Numbers in the text do not count, so a loop that throws "bad
  index 12", then "bad index 13", takes one place. The report keeps them.
- Only an uncaught error (`mechanism.handled` is false) may use the last five
  places. Warnings, logged messages and errors that were caught and logged
  share the other five, so they never hide a crash.
- **Both numbers are provisional.** 10 keeps 500 bad page loads a month within
  the quota. If one fault regularly hides another behind the limit, raise it;
  if a month runs out, lower it.
- `MAX_REPORTS` stands on the privacy page.

## Example

```ts
const mayGo = createReportLimit();
if (!mayGo(event)) return null;
```

## Tests

`report-limit.test.ts`, `report-limit.property.test.ts` (any order of errors
and warnings).
