/**
 * The HUD menu's entries, in one list: Copy log for everyone, Copy revisit
 * correction log once an AR session wrote one, and the alignment debug panel
 * when `?debug=1` mounted it.
 *
 * Both copy entries run the same flow as the summary's Copy Log button
 * (`copyLogWithFeedback`): the busy label on the row, a toast after a copy,
 * and on a refused clipboard the menu's manual-copy sheet. The sheet says
 * itself that the browser refused, so the refusal gets no error toast on
 * top of it (a toast there would also float over the sheet's buttons).
 *
 * @see hud-menu-items.ts.md
 */

import {
  COPY_LOG_MESSAGES,
  copyLogWithFeedback,
  type CopyLogDeps,
} from './copy-log-button';
import type { HudMenuItem } from './hud-overflow-menu';

export const HUD_MENU_COPY_LOG_LABEL = 'Copy log';
export const HUD_MENU_REVISIT_LOG_LABEL = 'Copy revisit correction log';

/**
 * The controls the open menu must never cover (ids in `index.html`): the
 * recording row, and in replay the playback row.
 */
export const HUD_MENU_KEEP_OUT_IDS: readonly string[] = Object.freeze([
  'btn-start',
  'btn-stop',
  'recording-indicator',
  'btn-ref-point',
  'btn-new-ref-point',
  'map-pill',
  'replay-play-pill',
  'replay-progress',
  'btn-camera-toggle',
  'replay-map-pill',
]);
const HUD_MENU_DEBUG_PANEL_LABEL = 'Alignment debug panel';

/** The part of the debug wheel the menu opens and closes. */
export interface HudMenuDebugPanel {
  toggle(): void;
}

export interface HudMenuItemsDeps {
  readonly copyLog: CopyLogDeps;
  /** The debug panel, or null without `?debug=1`. */
  readonly getDebugPanel: () => HudMenuDebugPanel | null;
  /**
   * The current or last AR session's revisit correction log, or null before
   * any session with the correction on.
   */
  readonly getRevisitLog: () => string | null;
}

/** One copy entry: `copyLogWithFeedback` on the row, the sheet on a refusal. */
function copyItem(
  id: string,
  label: string,
  copyLog: CopyLogDeps,
  visible: () => boolean
): HudMenuItem {
  return {
    id,
    label,
    icon: 'copy',
    visible,
    run: async ({ row, close, showManualCopy }) => {
      await copyLogWithFeedback(row, copyLog, {
        onCopied: close,
        onRefused: (text) => showManualCopy(label, text),
      });
    },
  };
}

export function createHudMenuItems(deps: HudMenuItemsDeps): HudMenuItem[] {
  const copyLog: CopyLogDeps = {
    ...deps.copyLog,
    notify: (message, severity) => {
      if (message !== COPY_LOG_MESSAGES.failed) {
        deps.copyLog.notify(message, severity);
      }
    },
  };
  const revisitLog: CopyLogDeps = {
    ...copyLog,
    getText: () => {
      const text = deps.getRevisitLog();
      if (text === null) throw new Error('No revisit correction log');
      return text;
    },
  };
  return [
    copyItem('copy-log', HUD_MENU_COPY_LOG_LABEL, copyLog, () => true),
    copyItem(
      'revisit-log',
      HUD_MENU_REVISIT_LOG_LABEL,
      revisitLog,
      () => deps.getRevisitLog() !== null
    ),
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
