/**
 * Why these tests matter: the HUD menu carries no copy-log entries (every
 * diagnostic is in the recording zip), and the alignment debug entry must
 * exist exactly when `?debug=1` mounted the panel.
 */
import { describe, expect, it, vi } from 'vitest';

import { createHudMenuItems, type HudMenuDebugPanel } from './hud-menu-items';

const context = () => ({
  close: vi.fn(),
});

describe('createHudMenuItems', () => {
  // Why: copy-log controls were removed because the recording zip carries
  // diagnostics/logs.txt and the revisit diagnostics notes.
  it('contains no copy entries and shows the debug entry only with a panel', () => {
    let panel: HudMenuDebugPanel | null = null;
    const items = createHudMenuItems({
      getDebugPanel: () => panel,
    });
    expect(items.map((i) => i.id)).toEqual(['alignment-debug']);
    const debug = items[0]!;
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
