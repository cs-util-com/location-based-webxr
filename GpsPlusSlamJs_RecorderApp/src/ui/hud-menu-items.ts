/**
 * The HUD menu's entries, in one list: Copy log for everyone, and the
 * alignment debug panel when `?debug=1` mounted it.
 *
 * Copy log runs the same flow as the summary's Copy Log button
 * (`copyLogWithFeedback`): the busy label on the row, a toast for both
 * outcomes, and on a refused clipboard the menu's manual-copy sheet.
 *
 * @see hud-menu-items.ts.md
 */

import { copyLogWithFeedback, type CopyLogDeps } from './copy-log-button';
import type { HudMenuItem } from './hud-overflow-menu';

export const HUD_MENU_COPY_LOG_LABEL = 'Copy log';
export const HUD_MENU_DEBUG_PANEL_LABEL = 'Alignment debug panel';

/** The part of the debug wheel the menu opens and closes. */
export interface HudMenuDebugPanel {
  toggle(): void;
}

export interface HudMenuItemsDeps {
  readonly copyLog: CopyLogDeps;
  /** The debug panel, or null without `?debug=1`. */
  readonly getDebugPanel: () => HudMenuDebugPanel | null;
}

export function createHudMenuItems(deps: HudMenuItemsDeps): HudMenuItem[] {
  return [
    {
      id: 'copy-log',
      label: HUD_MENU_COPY_LOG_LABEL,
      icon: 'copy',
      visible: () => true,
      run: async ({ row, close, showManualCopy }) => {
        await copyLogWithFeedback(row, deps.copyLog, {
          onCopied: close,
          onRefused: (text) => showManualCopy(HUD_MENU_COPY_LOG_LABEL, text),
        });
      },
    },
    {
      id: 'alignment-debug',
      label: HUD_MENU_DEBUG_PANEL_LABEL,
      icon: 'sliders',
      group: 'debug',
      visible: () => deps.getDebugPanel() !== null,
      run: ({ close }) => {
        close();
        deps.getDebugPanel()?.toggle();
      },
    },
  ];
}
