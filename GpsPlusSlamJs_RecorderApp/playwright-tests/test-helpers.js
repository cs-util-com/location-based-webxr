/**
 * Shared Test Helpers for Playwright E2E Tests
 *
 * This module consolidates commonly used helper functions across multiple
 * test files to reduce code duplication and improve maintainability.
 *
 * Why this file exists: Multiple spec files (enter-ar-flow, setup-modal,
 * map-browser) contained duplicated helper functions for common
 * operations like setting storage/permission states. Centralizing them ensures
 * consistent behavior and easier maintenance.
 */

import { expect } from '@playwright/test';

/**
 * Default timeout (ms) for waitForFunction calls that wait for testHooks.
 *
 * Why this constant exists: Centralises the timeout so every helper and
 * spec file uses the same value. Changing it in one place updates all
 * waitForFunction calls. The value must cover the slowest observed
 * Vite-module-graph evaluation time.
 *
 * Measured baselines:
 *   - Typical: 100-200 ms, Max observed: ~350 ms
 *   - 5 000 ms gives a ~14× safety margin over worst case.
 *   - If this ever fires, investigate module-load time rather than
 *     increasing the value.
 */
export const TEST_HOOKS_TIMEOUT_MS = 5_000;

/**
 * Inject a fake `navigator.xr` so the app sees WebXR as "supported" and
 * stays in recording mode instead of switching to replay mode.
 *
 * MUST be called BEFORE `page.goto('/')` — `addInitScript` runs before any
 * page script so the fake is in place when `checkAllPermissions()` probes
 * `navigator.xr.isSessionSupported('immersive-ar')`.
 *
 * Why this helper exists: Playwright's Chromium does not support WebXR.
 * Without this fake, the app enters replay mode on every page load, hiding
 * recording-specific UI elements (settings button, enter-AR flow, etc.) and
 * causing all recording-UI e2e tests to time out.
 *
 * @param {import('@playwright/test').Page} page - Playwright page object
 */
export async function fakeWebXRSupport(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'xr', {
      value: {
        isSessionSupported: () => Promise.resolve(true),
        requestSession: () =>
          Promise.reject(
            new Error('Fake WebXR — session not available in Playwright')
          ),
      },
      writable: true,
      configurable: true,
    });
  });
}

/**
 * Dispatches an action of the start screen's state, for what no desktop
 * browser reaches: a phone with AR, a refused camera, a folder being read.
 *
 * @param {import('@playwright/test').Page} page - Playwright page object
 * @param {string} name - Action name in `src/state/start-screen-slice.ts`
 * @param {unknown} [payload] - The action's payload
 */
export async function startScreen(page, name, payload) {
  await page.evaluate(
    ([action, value]) => window.testHooks.startScreen(action, value),
    /** @type {const} */ ([name, payload])
  );
}

const ALLOWED = { supported: true, granted: true };

/**
 * The permissions as the browser would report them, all allowed unless named.
 *
 * @param {import('@playwright/test').Page} page - Playwright page object
 * @param {Record<string, {supported: boolean, granted: boolean|null, error?: string}>} [other]
 */
export async function setPermissions(page, other = {}) {
  await startScreen(page, 'permissionsRead', {
    webxr: ALLOWED,
    camera: ALLOWED,
    geolocation: ALLOWED,
    orientation: ALLOWED,
    fileSystem: ALLOWED,
    allMandatoryReady: true,
    ...other,
  });
}

/**
 * Waits until the start screen knows what this device can do; before that a
 * real answer could still replace the one a spec sets.
 *
 * @param {import('@playwright/test').Page} page - Playwright page object
 */
export async function waitForStartScreen(page) {
  await waitForTestHooks(page);
  await expect(page.locator('#start-hint')).not.toHaveText(
    'Checking what this device can do.'
  );
}

/**
 * Opens the page of the incomplete recordings. While one needs a decision, it
 * is what the main button leads to.
 *
 * @param {import('@playwright/test').Page} page - Playwright page object
 */
export async function openIncomplete(page) {
  const go = page.locator('#start-go');
  await expect(go).toHaveText(/^Look at/);
  await go.click();
  await expect(page.locator('#unfinished-sheet')).toBeVisible();
}

/**
 * The full `window.testHooks` surface the app exposes — the single source of
 * truth shared by `waitForTestHooks` and the coverage-guard spec in
 * `test-hooks-verification.spec.js`.
 *
 * Why one list: the previous duplicated lists (an inline `&&` chain here plus
 * an `expectedHooks` copy in the guard spec) let a hook go from the app while
 * both stale lists kept requiring it, which hung every spec's `beforeEach`. Keep
 * this list exactly in sync with the `window.testHooks` literal in
 * `src/main.ts`; the guard spec fails with a precise message when it drifts
 * in either direction.
 */
export const REQUIRED_TEST_HOOKS = [
  // The in-recording settings wheel
  'getDebugWheelValues',
  'hideSetupModal',
  'showRecordingControls',
  'showSessionSummary',
  // A recording without AR, ended into the real summary
  'startRecordingWithoutAr',
  'stopRecordingWithoutAr',
  // The summary while the zip packages in the background, then ready or failed
  'packageRecordingWithoutAr',
  'finishPackagingWithoutAr',
  // A whole recording into a chosen file, without AR
  'recordWalkWithoutAr',
  // The start screen's store, for states no desktop browser reaches
  'startScreen',
  'listRecordings',
  'showToast',
];

/**
 * Wait for core testHooks to be available.
 * Use this in beforeEach when tests depend on testHooks being ready.
 *
 * @param {import('@playwright/test').Page} page - Playwright page object
 */
export async function waitForTestHooks(page) {
  await page.waitForFunction(
    (names) =>
      !!window.testHooks &&
      names.every((n) => typeof window.testHooks[n] === 'function'),
    REQUIRED_TEST_HOOKS,
    { timeout: TEST_HOOKS_TIMEOUT_MS }
  );
}

/**
 * Wait for specific testHooks to be available.
 * Prefer this over a local waitForFunction when a spec only needs a
 * subset of hooks — it keeps the timeout centralised.
 *
 * @param {import('@playwright/test').Page} page
 * @param {(hooks: Record<string, unknown>) => boolean} predicate
 *   Function evaluated in the browser context that receives
 *   `window.testHooks` and returns `true` when the required hooks exist.
 */
export async function waitForTestHooksSubset(page, predicate) {
  await page.waitForFunction(predicate, { timeout: TEST_HOOKS_TIMEOUT_MS });
}
