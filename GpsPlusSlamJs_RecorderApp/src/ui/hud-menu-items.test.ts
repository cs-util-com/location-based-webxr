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
  HUD_MENU_REVISIT_LOG_LABEL,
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
      getRevisitLog: () => null,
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
      getRevisitLog: () => null,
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
      getRevisitLog: () => null,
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

  // Why: the revisit correction log is how a field tester hands over what
  // the experimental correction did; it must copy through the same flow as
  // Copy log (busy row, toast, manual-copy sheet on a refusal), and the row
  // must not offer a copy before any AR session wrote a log.
  it('shows the revisit log entry only once a session wrote a log', () => {
    let revisit: string | null = null;
    const items = createHudMenuItems({
      copyLog: { getText: () => '', notify: vi.fn() },
      getDebugPanel: () => null,
      getRevisitLog: () => revisit,
    });
    const entry = items.find((i) => i.id === 'revisit-log')!;
    expect(entry.label).toBe(HUD_MENU_REVISIT_LOG_LABEL);
    expect(entry.group).toBeUndefined();
    expect(entry.visible()).toBe(false);
    revisit = 'switch 1';
    expect(entry.visible()).toBe(true);
  });

  it('copies the revisit log, says so, and closes the menu', async () => {
    const notify = vi.fn();
    const write = vi.fn(() => Promise.resolve());
    const items = createHudMenuItems({
      copyLog: { getText: () => 'the app log', write, notify },
      getDebugPanel: () => null,
      getRevisitLog: () => 'the revisit log',
    });
    const ctx = context();
    let busyDuringWrite: boolean | undefined;
    write.mockImplementation(() => {
      busyDuringWrite = ctx.row.disabled;
      return Promise.resolve();
    });
    await items.find((i) => i.id === 'revisit-log')!.run(ctx);
    expect(busyDuringWrite).toBe(true);
    expect(write).toHaveBeenCalledWith('the revisit log');
    expect(notify).toHaveBeenCalledWith(COPY_LOG_MESSAGES.done, 'info');
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(ctx.row.disabled).toBe(false);
  });

  it('shows the revisit log in the manual-copy sheet when the clipboard refuses', async () => {
    const notify = vi.fn();
    const items = createHudMenuItems({
      copyLog: {
        getText: () => 'the app log',
        write: () => Promise.reject(new Error('denied')),
        notify,
      },
      getDebugPanel: () => null,
      getRevisitLog: () => 'the revisit log',
    });
    const ctx = context();
    await items.find((i) => i.id === 'revisit-log')!.run(ctx);
    expect(notify).not.toHaveBeenCalled();
    expect(ctx.showManualCopy).toHaveBeenCalledWith(
      HUD_MENU_REVISIT_LOG_LABEL,
      'the revisit log'
    );
    expect(ctx.close).not.toHaveBeenCalled();
    expect(ctx.row.disabled).toBe(false);
  });

  it('says it could not read the revisit log when it is gone at the tap', async () => {
    const notify = vi.fn();
    const write = vi.fn(() => Promise.resolve());
    const items = createHudMenuItems({
      copyLog: { getText: () => 'the app log', write, notify },
      getDebugPanel: () => null,
      getRevisitLog: () => null,
    });
    const ctx = context();
    await items.find((i) => i.id === 'revisit-log')!.run(ctx);
    expect(write).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(COPY_LOG_MESSAGES.unreadable, 'error');
    expect(ctx.showManualCopy).not.toHaveBeenCalled();
  });
});
