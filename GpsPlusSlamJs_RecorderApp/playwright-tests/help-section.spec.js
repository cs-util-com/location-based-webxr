import { test, expect } from './e2e-test.js';
import { fakeWebXRSupport, waitForStartScreen } from './test-helpers.js';

/**
 * "About this app": what the recorder is for and what its words mean.
 *
 * Why this test matters: the words on the start screen are not known to
 * someone new, and the screen itself stays short, so the explanation has to be
 * one tap away and complete.
 */
test('the first visit explains itself, and About explains the words, the legal notice and the way to the settings', async ({
  page,
}) => {
  await fakeWebXRSupport(page);
  await page.goto('/');
  await waitForStartScreen(page);
  await expect(page.locator('#start-sub')).toContainText(/zip/i);

  const about = page.locator('#start-about');
  await page.locator('#start-about-link').click();
  await expect(about).toBeVisible();
  await expect(about).toContainText(/photos[\s\S]*AR[\s\S]*GPS/i);
  // The concrete thing a person gets, not "3D reconstructions".
  await expect(about).toContainText(/COLMAP/i);
  await expect(about).toContainText(/reference point/i);
  await expect(page.getByTestId('legal-link')).toHaveAttribute(
    'href',
    '/legal/'
  );

  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
  await expect(page.locator('#start-about-link')).toBeFocused();

  // What a scenario is stands where one is chosen.
  await page.locator('[data-row="scenario"] button').click();
  await expect(page.locator('#start-scenario')).toContainText(
    /place you visit again[\s\S]*reference points/i
  );
  await page.keyboard.press('Escape');

  // The explaining lines are for the first visit only.
  await page.reload();
  await waitForStartScreen(page);
  await expect(page.locator('#start-sub')).toBeHidden();
});
