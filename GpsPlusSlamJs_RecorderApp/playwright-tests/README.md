# E2E Tests (Playwright)

This directory contains end-to-end tests for the GpsPlusSlamJs Recorder App using Playwright.

## Running Tests

```bash
# From GpsPlusSlamJs_RecorderApp directory
npm run test:e2e
```

## Test Files

| File                              | Purpose                                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `smoke.spec.js`                   | Basic app loading and element existence checks                                                 |
| `setup-modal.spec.js`             | The start screen and its pages                                                                 |
| `session-packaging.spec.js`       | The summary while the zip packages, and the setup screen list of recordings never packaged     |
| `photo-positions.spec.js`         | The exact photo positions added to a finished zip, and what a page that dies on the way leaves |
| `splat-scan.spec.js`              | A scan for a splat (`?for=splat`): one line and Done, the way back, settings untouched         |
| `enter-ar-flow.spec.js`           | Complete flow from setup to AR mode entry                                                      |
| `button-states.spec.js`           | Button labels, HUD text and the controls layout                                                |
| `hud-menu-layout.spec.js`         | The HUD menu at phone, landscape and desktop sizes: width kept, controls and map pill free     |
| `debug-wheel.spec.js`             | The debug panel behind `?debug=1`, opened from the HUD menu                                    |
| `settings-modal.spec.js`          | Settings modal interactions and persistence                                                    |
| `ref-point-picker.spec.js`        | Reference point picker modal interactions                                                      |
| `test-hooks-verification.spec.js` | Keeps the hook list equal to the exposed testHooks                                             |

## Testing Guidelines

### ✅ DO: Use Test Hooks for Application Logic

The app exposes `window.testHooks` in dev mode for e2e testing. **Always prefer these over DOM manipulation.**

```javascript
// Wait for hooks to be available (they're set up asynchronously)
await page.waitForFunction(() => window.testHooks?.startScreen, {
  timeout: 5000,
});

// Call the real application function
await startScreen(page, 'scenariosFound', ['Scenario1', 'Scenario2']);
```

### ✅ DO: Interact Like Users

Click real buttons, fill real inputs, and use Playwright's locators:

```javascript
await page.locator('#start-go').click();
await page.getByRole('button', { name: /^Settings/ }).click();
```

### ✅ DO: Wait for Real State Changes

Use Playwright's built-in assertions that auto-wait:

```javascript
await expect(button).toBeEnabled();
await expect(modal).toBeHidden();
await expect(input).toHaveValue('expected');
```

### ❌ DON'T: Manipulate DOM Directly

This bypasses application logic and can mask bugs:

```javascript
// BAD - bypasses real behavior
await page.evaluate(() => {
  document.getElementById('btn-start').classList.add('hidden');
  document.getElementById('btn-stop').classList.remove('hidden');
});

// GOOD - calls real function
await page.evaluate(() => {
  window.testHooks.showRecordingControls();
});
```

### ❌ DON'T: Dispatch Events Manually

If the real code doesn't dispatch an event, your test shouldn't either:

```javascript
// BAD - no tap does this
select.dispatchEvent(new Event('change'));

// GOOD - the state the app itself would have
await startScreen(page, 'scenariosFound', ['Scenario1']);
```

### When DOM Manipulation Is Acceptable

Some cases where direct DOM access is okay:

1. **Hiding blocking modals** to access elements behind them:

   ```javascript
   await page.evaluate(() => {
     document.getElementById('setup-modal')?.classList.add('hidden');
   });
   ```

2. **Verifying element structure** (existence, attributes) as baseline checks

3. **Setting up fixtures** that have no corresponding app function

## Available Test Hooks

`window.testHooks` exists in dev mode only. Its functions are described in [`src/test-utils/e2e-hooks.ts.md`](../src/test-utils/e2e-hooks.ts.md), the helpers around them in [`test-helpers.js.md`](test-helpers.js.md).

### Example: Complete Test Pattern

```javascript
test('AR is offered once everything is settled', async ({ page }) => {
  // 1. Wait for the app and what it found out about the device
  await fakeWebXRSupport(page);
  await page.goto('/');
  await waitForStartScreen(page);

  // 2. Bring it into a state this browser cannot reach
  await setPermissions(page);
  await startScreen(page, 'saveFileSettled', {
    status: 'chosen',
    name: 'walk.zip',
  });

  // 3. Assert on what the user sees
  await expect(page.locator('#start-go')).toHaveText('Open AR');
});
```

## Adding New Test Hooks

If you need to test a function that isn't exposed:

1. Export the function from its module (e.g., `src/ui/hud.ts`)
2. Add it to `window.testHooks` in `src/test-utils/e2e-hooks.ts` and to `REQUIRED_TEST_HOOKS` in `test-helpers.js`

3. Use it in tests with proper waiting for async initialization
