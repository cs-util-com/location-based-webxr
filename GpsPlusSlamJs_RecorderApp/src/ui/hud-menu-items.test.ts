/**
 * Why these tests matter: Copy log from the HUD must end visibly on both
 * outcomes (a toast after a copy, the manual-copy sheet alone when the
 * clipboard refuses),
 * and the debug entry must exist exactly when `?debug=1` mounted the panel,
 * since it replaced the panel's own gear.
 */
import { describe, expect, it, vi } from 'vitest';

import { COPY_LOG_MESSAGES } from './copy-log-button';
import {
  HUD_MENU_COPY_LOG_LABEL,
  createHudMenuItems,
  type HudMenuDebugPanel,
} from './hud-menu-items';

const context = () => ({
  row: { disabled: false, textContent: 'Copy log' as string | null },
  close: vi.fn(),
  showManualCopy: vi.fn(),
});

describe('createHudMenuItems', () => {
  it('copies the log, says so, and closes the menu', async () => {
    const notify = vi.fn();
    const write = vi.fn(() => Promise.resolve());
    const [copy] = createHudMenuItems({
      copyLog: { getText: () => 'the log', write, notify },
      getDebugPanel: () => null,
    });
    const ctx = context();
    await copy!.run(ctx);
    expect(write).toHaveBeenCalledWith('the log');
    expect(notify).toHaveBeenCalledWith(COPY_LOG_MESSAGES.done, 'info');
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(ctx.row.disabled).toBe(false);
  });

  // Why: the sheet already says the browser refused; an error toast on top
  // repeats it and floats over the sheet's buttons.
  it('shows the manual-copy sheet when the clipboard refuses, without an error toast', async () => {
    const notify = vi.fn();
    const [copy] = createHudMenuItems({
      copyLog: {
        getText: () => 'the log',
        write: () => Promise.reject(new Error('denied')),
        notify,
      },
      getDebugPanel: () => null,
    });
    const ctx = context();
    await copy!.run(ctx);
    expect(notify).not.toHaveBeenCalled();
    expect(ctx.showManualCopy).toHaveBeenCalledWith(
      HUD_MENU_COPY_LOG_LABEL,
      'the log'
    );
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it('shows the debug entry only with a panel, and toggles it after closing', () => {
    let panel: HudMenuDebugPanel | null = null;
    const items = createHudMenuItems({
      copyLog: { getText: () => '', notify: vi.fn() },
      getDebugPanel: () => panel,
    });
    const debug = items.find((i) => i.id === 'alignment-debug')!;
    expect(debug.group).toBe('debug');
    expect(debug.visible()).toBe(false);
    panel = { toggle: vi.fn() };
    expect(debug.visible()).toBe(true);
    const ctx = context();
    void debug.run(ctx);
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(panel.toggle).toHaveBeenCalledTimes(1);
  });
});
