/**
 * The HUD menu's entries, in one list: today only the alignment debug panel
 * when `?debug=1` mounted it. Without any visible entry the menu hides its
 * dots.
 *
 * @see hud-menu-items.ts.md
 */

import type { HudMenuItem } from './hud-overflow-menu';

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
  /** The debug panel, or null without `?debug=1`. */
  readonly getDebugPanel: () => HudMenuDebugPanel | null;
}

export function createHudMenuItems(deps: HudMenuItemsDeps): HudMenuItem[] {
  return [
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
