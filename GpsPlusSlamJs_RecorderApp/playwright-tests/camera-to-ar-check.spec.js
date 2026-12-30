import { test, expect } from './e2e-test.js';

/**
 * Camera to AR check page - boot coverage. The page is used on a phone, where
 * nobody can re-run a suite: a module that throws on load or a renamed element
 * would cost the trial. AR itself cannot run headless, and the headless shell
 * has no camera, so a canvas stands in for its stream.
 */
test('camera to AR check shows the camera and lists a start without AR @pr', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => {
      const canvas = document.createElement('canvas');
      canvas.getContext('2d').fillRect(0, 0, 1, 1);
      return Promise.resolve(canvas.captureStream());
    };
  });
  await page.goto('/camera-to-ar-check.html');

  await expect(page.locator('#ca-video')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('#ca-list')).toContainText('Error:');
  // The camera is back, so the check can be repeated.
  await expect(page.locator('#ca-video')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
  expect(errors).toEqual([]);
});
