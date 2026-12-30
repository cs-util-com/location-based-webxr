# `report-setting.ts`

## Purpose

The site's one switch for error reports, as a setting. Used by `legal-report-switch.ts`.

## Public API

- `reportsAreOn()`, `setReportsOn(on)`, `onReportsChange(listener)`: see the
  framework's sidecar. None throws.

## Invariants & assumptions

- **Deliberate copy (shared-helper rule)** of
  `GpsPlusSlamJs_AppFramework/src/utils/report-setting.ts`: this package does not depend
  on the framework. That file's sidecar holds the behaviour and the reasons.
  Only the exports nothing here needs are left out.

## Example

```ts
if (!setReportsOn(false)) say("not kept");
```

## Tests

The behaviour is tested on the framework's file;
`tests/repo-config/legal-page.test.js` holds this copy to it.
