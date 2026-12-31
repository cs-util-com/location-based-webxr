import { test, expect } from './e2e-test.js';

/**
 * Replay Mode E2E Tests
 *
 * These tests verify the desktop replay UX that appears when WebXR is not
 * supported (the default in Playwright's Chromium — no fakeWebXRSupport).
 *
 * Why these tests matter:
 * - The unit tests of the replay mock heavily (WebGLRenderer, OrbitControls, FileSystemDirectoryHandle).
 *   These E2E tests verify the real browser behavior: no WebXR detected →
 *   replay setup UI shown → correct elements visible/hidden.
 * - The replay mode is specifically designed for desktop browsers, so it MUST
 *   work in Playwright's Chromium without any WebXR faking.
 */

test.describe('Replay Mode — Desktop Browser', () => {
  // NOTE: We intentionally do NOT call fakeWebXRSupport(page) here.
  // Playwright's Chromium has no WebXR, so the app should auto-detect
  // this and switch to replay mode.

  test('without WebXR the page boots to the start screen for replay, on a clean console @pr', async ({
    page,
  }) => {
    // Known, expected error patterns when WebXR is unavailable in Playwright's
    // Chromium. Only these specific patterns are suppressed — any other error
    // (even if it happens to mention "xr" as a substring) will fail the test.
    // This avoids the broad `includes('xr')` filter that could hide real bugs
    // (e.g. errors containing "extra", "extraneous", etc.).
    const EXPECTED_WEBXR_PATTERNS = [
      /webxr/i, // Three.js or browser WebXR availability warnings
      /navigator\.xr/i, // Direct navigator.xr access errors
      /immersive-ar/i, // Session-type-specific errors
      /xrsession/i, // XRSession API errors
      /xrwebgllayer/i, // XR rendering layer errors
      /ar.*not.*support/i, // "AR not supported" messages from xr-error-handler
      /failed to start ar/i, // Unknown XR error fallback message
    ];

    function isExpectedWebXRError(text) {
      return EXPECTED_WEBXR_PATTERNS.some((pattern) => pattern.test(text));
    }

    const consoleErrors = [];

    page.on('console', (message) => {
      if (message.type() === 'error') {
        const text = message.text();
        if (!isExpectedWebXRError(text)) {
          consoleErrors.push(text);
        }
      }
    });

    page.on('pageerror', (error) => {
      if (!isExpectedWebXRError(error.message)) {
        consoleErrors.push(error.message);
      }
    });

    await page.goto('/');

    await test.step('the start screen offers replay', async () => {
      await expect(
        page.getByRole('heading', { name: 'Replay a walk' })
      ).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('#start-rows')).toContainText(
        'This device cannot record'
      );
    });

    await test.step('what only a recording needs is hidden', async () => {
      for (const key of ['ar', 'camera', 'place', 'file', 'scenario']) {
        await expect(page.locator(`[data-row="${key}"]`)).toBeHidden();
      }
    });

    await test.step('the main button opens the folder, and the settings are there', async () => {
      await expect(page.locator('#start-go')).toBeEnabled();
      await expect(page.locator('#start-go')).toHaveText(
        'Open recordings folder'
      );
      await expect(page.locator('[data-row="settings"]')).toBeVisible();
    });

    // Why: the speed is set while the replay runs, never before it, and the
    // presets there include slow motion.
    await test.step('no speed control on setup; slow-motion presets in the live overlay', async () => {
      await expect(page.locator('#replay-speed-input')).not.toBeVisible();
      expect(await page.locator('.replay-speed-preset').count()).toBe(0);

      // The seven presets are in the page, hidden until a replay starts.
      await expect(page.locator('.replay-live-speed')).toHaveCount(7);
      await expect(page.locator('[data-replay-speed="0.1"]')).toBeAttached();
      await expect(page.locator('[data-replay-speed="0.2"]')).toBeAttached();
      await expect(page.locator('[data-replay-speed="0.5"]')).toBeAttached();
      await expect(page.locator('[data-replay-speed="1"]')).toBeAttached();
      await expect(page.locator('[data-replay-speed="10"]')).toBeAttached();
    });

    await test.step('nothing can start before a recording is chosen', async () => {
      await page.locator('[data-row="older"] button').click();
      const go = page.getByTestId('older-go');
      await expect(go).toHaveText('Open recordings folder');
      await page.evaluate(() =>
        window.testHooks.listRecordings([
          {
            filename: 'walk.zip',
            scenario: 'park',
            path: [{ lat: 10, lng: 10 }],
          },
        ])
      );
      await expect(go).toHaveText(/^Replay Jan \d, 2026/);
      // Off by default, so that a replay matches what was seen live.
      const ignoreLoopClosures = page.locator('#replay-ignore-loop-closures');
      await expect(ignoreLoopClosures).toBeVisible();
      await expect(ignoreLoopClosures).not.toBeChecked();
    });

    await test.step('the console stayed clean', async () => {
      // Wait for the status text to confirm initialization is complete.
      // We avoid `waitForLoadState('networkidle')` here because Vite's
      // dev server keeps an HMR WebSocket open indefinitely, which
      // prevents 'networkidle' from resolving and causes timeouts under
      // concurrent worker load.
      await expect(page.locator('#status-text')).toContainText('Replay mode', {
        timeout: 10_000,
      });

      expect(consoleErrors).toEqual([]);
    });
  });
});
