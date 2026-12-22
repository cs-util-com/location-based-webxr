// @vitest-environment jsdom
/**
 * Why this test matters: the open HUD menu stays off exactly the controls
 * listed in `HUD_MENU_KEEP_OUT_IDS`. A button added to the recording or the
 * replay row without joining that list would be covered by the menu in
 * landscape, and no layout e2e runs in replay. So every button in both rows
 * must sit inside a listed control, and every listed id must exist.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { HUD_MENU_KEEP_OUT_IDS } from './hud-overflow-menu';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const page = new DOMParser().parseFromString(
  readFileSync(resolve(appRoot, 'index.html'), 'utf8'),
  'text/html'
);

describe('HUD_MENU_KEEP_OUT_IDS', () => {
  it('names controls that exist in the page', () => {
    const missing = HUD_MENU_KEEP_OUT_IDS.filter(
      (id) => page.getElementById(id) === null
    );
    expect(missing).toEqual([]);
  });

  it('covers every button of the recording and the replay row', () => {
    const kept = HUD_MENU_KEEP_OUT_IDS.map((id) => page.getElementById(id));
    const buttons = [
      ...page.querySelectorAll('#controls button, #replay-controls button'),
    ];
    expect(buttons.length).toBeGreaterThan(10);
    const uncovered = buttons
      .filter((b) => !kept.some((k) => k !== null && k.contains(b)))
      .map((b) => b.id || b.outerHTML.slice(0, 60));
    expect(uncovered).toEqual([]);
  });
});
