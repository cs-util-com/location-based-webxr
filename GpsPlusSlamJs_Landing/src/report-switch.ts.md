# `report-switch.ts`

## Purpose

The checkbox "Send error reports", for the privacy page. Used by `legal-report-switch.ts`.

## Public API

- `mountReportSwitches(doc?)`: fills every element with the attribute
  `data-report-switch`.

## Invariants & assumptions

- **Deliberate copy (shared-helper rule)** of
  `GpsPlusSlamJs_AppFramework/src/utils/report-switch.ts`: this package does not depend
  on the framework. That file's sidecar holds the behaviour and the reasons.
  Only the exports nothing here needs are left out.

## Example

```ts
mountReportSwitches();
```

## Tests

The behaviour is tested on the framework's file;
`tests/repo-config/legal-page.test.js` holds this copy to it.
