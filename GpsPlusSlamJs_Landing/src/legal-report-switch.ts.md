# `legal-report-switch.ts` - the privacy page's switch for error reports

## Purpose

Fills the checkbox "Send error reports" into `legal/index.html`
(`data-report-switch`). The page's only script; its text reads the same
without it.

## Public API

None; importing it mounts the switch.

## Invariants

- `report-switch.ts` is this package's guarded copy of the framework's.
- No error service is loaded.

## Tests

The framework's `report-switch.test.ts`; `playwright-tests/legal.spec.js`
switches it off and reloads.
