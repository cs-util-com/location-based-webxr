# test-helpers.js

## Purpose

Shared test helper module that centralizes commonly used helper functions across all Playwright E2E spec files. Eliminates duplication and ensures consistent behavior.

## Public API

| Export                              | Parameters                                             | Description                                                                                                                              |
| ----------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_HOOKS_TIMEOUT_MS`             | — (constant: `5_000`)                                  | Centralised timeout for all `waitForFunction` calls that gate on `window.testHooks`. Change this single value to adjust every helper.    |
| `fakeWebXRSupport(page)`            | `page`: Playwright Page                                | Injects a fake `navigator.xr` so the app stays in recording mode. Must be called **before** `page.goto('/')`.                            |
| `startScreen(page, name, payload?)` | `name`: an action of `src/state/start-screen-slice.ts` | Dispatches it, for states no desktop browser reaches.                                                                                    |
| `setPermissions(page, other?)`      | `other`: permissions that differ from "allowed"        | The permissions as the browser would report them.                                                                                        |
| `waitForStartScreen(page)`          | `page`: Playwright Page                                | Waits for the hooks and until the start screen knows what the device can do.                                                             |
| `openIncomplete(page)`              | `page`: Playwright Page                                | Opens the page of the incomplete recordings by the main button.                                                                          |
| `REQUIRED_TEST_HOOKS`               | (constant)                                             | Every hook the app exposes.                                                                                                              |
| `waitForTestHooks(page)`            | `page`: Playwright Page                                | Waits for **all** `window.testHooks` functions to be available. Should be called in `beforeEach` of every spec file that uses testHooks. |

## Invariants & Design Decisions

- `setPermissions` after `waitForStartScreen`: before that, a real answer could still replace the one a spec sets.
- **`waitForTestHooks` is the canonical wait point**: A spec calls it, or `waitForStartScreen`, before it uses a hook. This is the single source of truth for which hooks must be present. A test in `test-hooks-verification.spec.js` verifies that `waitForTestHooks` covers all exposed hooks.
- **No local copies**: Spec files must not define their own `waitForTestHooks` — always import from this module.

## Tests

Covered indirectly by every spec file that imports from it. The `test-hooks-verification.spec.js` test "REQUIRED_TEST_HOOKS matches the exposed window.testHooks surface" validates that `waitForTestHooks` stays in sync with the actual hooks exposed by the app.
