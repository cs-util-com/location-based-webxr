import { browserLaunchArgs } from '../../scripts/e2e/browser-launch.mjs';
import { test, expect } from './e2e-test.js';

/**
 * Camera to AR check page - boot coverage. The page is used on a phone, where
 * nobody can re-run a suite: a module that throws on load or a renamed element
 * would cost the trial. AR itself cannot run headless.
 */
test.use({
  permissions: ['camera'],
  launchOptions: {
    args: [
      ...browserLaunchArgs(process.env),
      '--use-fake-device-for-media-stream',
    ],
  },
});

test('camera to AR check shows the camera and lists a start without AR @pr', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/camera-to-ar-check.html');

  await expect(page.locator('#ca-video')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#ca-list')).toContainText('Error:');
  // The camera is back, so the check can be repeated.
  await expect(page.locator('#ca-video')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
  expect(errors).toEqual([]);
});
