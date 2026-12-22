// @ts-check
/**
 * The in-recording settings wheel, opened from the HUD menu.
 *
 * Why this spec matters: the wheel is gated by a query parameter and mounted
 * into the AR overlay by main.ts wiring that no unit test executes. The two
 * things only a browser can prove are (1) that an ordinary URL shows NO
 * debug entry in the HUD menu - the flag is the sole surface change - and
 * (2) that with the flag the menu's entry opens the panel, and a preset
 * picked there reaches the wheel's values (the dispatch side is unit-tested;
 * the hook reads what the wheel holds). The RECORDING state is reached
 * through the existing `showRecordingControls` hook.
 */
import { test, expect } from '@playwright/test';
import { fakeWebXRSupport, waitForTestHooks } from './test-helpers.js';

test.describe('debug wheel', () => {
  test('is absent without the flag - the menu dots stay hidden, and the hook reports null @pr', async ({
    page,
  }) => {
    await fakeWebXRSupport(page);
    await page.goto('/');
    await waitForTestHooks(page);
    await page.evaluate(() => {
      window.testHooks.hideSetupModal();
      window.testHooks.showRecordingControls();
    });
    await expect(page.locator('#btn-hud-more')).toBeHidden();
    // The entry waits in the folded drawer, out of reach for touch, Tab and
    // a screen reader (hud-menu-keyboard.spec.js walks the Tab order).
    await expect(page.locator('#hud-menu-drawer')).toHaveAttribute('inert');
    await expect(page.locator('#debug-wheel-panel')).toHaveCount(0);
    const values = await page.evaluate(() =>
      window.testHooks.getDebugWheelValues()
    );
    expect(values).toBeNull();
  });

  test('with ?debug=1 the HUD menu opens the panel, a preset change reaches the wheel, and the sun check asks first @pr', async ({
    page,
  }) => {
    await fakeWebXRSupport(page);
    await page.goto('/?debug=1');
    await waitForTestHooks(page);
    // Reach the recording HUD as the app does after Enter AR: the modal down,
    // the recording controls up. Without a real AR session these two hooks
    // are the state machine's public steps.
    await page.evaluate(() => {
      window.testHooks.hideSetupModal();
      window.testHooks.showRecordingControls();
    });

    const more = page.locator('#btn-hud-more');
    await more.waitFor({ state: 'visible' });
    const panel = page.locator('#debug-wheel-panel');
    const openFromMenu = async () => {
      await more.click();
      await page.locator('[data-item="alignment-debug"]').click();
    };

    await test.step('the menu entry opens the panel and closes the menu', async () => {
      await expect(panel).toBeHidden();
      await openFromMenu();
      await expect(panel).toBeVisible();
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await expect(panel.locator('#debug-wheel-readout')).toHaveText(
        'waiting for the first GPS fix'
      );
    });

    await test.step('a preset change reaches the wheel', async () => {
      // Untouched first: the hook must say so, because an untouched wheel
      // dispatches nothing.
      const before = await page.evaluate(() =>
        window.testHooks.getDebugWheelValues()
      );
      expect(before).toMatchObject({ presetId: 'shipped', touched: false });

      await panel.locator('#debug-wheel-preset').selectOption('w90');
      const after = await page.evaluate(() =>
        window.testHooks.getDebugWheelValues()
      );
      expect(after).toMatchObject({ presetId: 'w90', touched: true });
    });

    // Why: the toggle, its safety note and the recorder glue are wired in
    // main.ts, which no unit test executes. Only a browser proves the box is
    // in the wheel, that enabling it shows the safety note in the overlay
    // root, and that declining leaves it off. The check itself needs a real
    // AR session (the field checklist), so the accepted path here only proves
    // the box stays on and no sun HUD appears without a session.
    const box = page.locator('#debug-wheel-sun-check');

    await test.step('declining the safety note leaves the sun check off', async () => {
      await expect(box).not.toBeChecked();
      await box.click();
      const cancel = page.getByTestId('confirm-dialog-cancel');
      await cancel.waitFor({ state: 'visible' });
      await expect(page.locator('#app')).toContainText(
        'Never look at the sun directly'
      );
      await cancel.click();
      await expect(box).not.toBeChecked();
      await expect(box).toBeEnabled();
      await expect(page.locator('#sun-check')).toHaveCount(0);
    });

    await test.step('accepting it turns the box on, with no sun HUD before an AR session', async () => {
      await box.click();
      const confirm = page.getByTestId('confirm-dialog-confirm');
      await confirm.waitFor({ state: 'visible' });
      await confirm.click();
      await expect(box).toBeChecked();
      await expect(box).toBeEnabled();
      await expect(page.locator('#sun-check')).toHaveCount(0);
    });

    await test.step('Done closes the panel, and the menu entry opens it again', async () => {
      await panel.locator('#debug-wheel-close').click();
      await expect(panel).toBeHidden();
      await openFromMenu();
      await expect(panel).toBeVisible();
    });
  });
});
