// @vitest-environment jsdom
/**
 * Why these tests matter: the HUD menu is the entry point for extra actions
 * such as the alignment debug panel under `?debug=1`. It must hide the dots
 * when no item is visible, show them when an item is visible, open and close
 * with one tap (the dots, a tap outside, Escape, the status), never let a
 * slide or a held press toggle it, keep a tap outside working for the
 * control it lands on, show only the items that say so, and never grow
 * into the bottom controls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  KEEP_OUT_GAP_PX,
  MIN_PILL_HEIGHT_PX,
  VIEWPORT_GAP_PX,
  createHudOverflowMenu,
  isDeliberateTap,
  nextMenuView,
  pillHeightLimit,
  visibleMenuRows,
  type HudMenuItem,
  type HudOverflowMenu,
} from './hud-overflow-menu';

const item = (over: Partial<HudMenuItem> = {}): HudMenuItem => ({
  id: 'alignment-debug',
  label: 'Alignment debug panel',
  icon: 'sliders',
  visible: () => true,
  run: vi.fn(),
  ...over,
});

describe('nextMenuView', () => {
  it('toggles between closed and the menu, and closes on dismiss', () => {
    expect(nextMenuView('closed', 'toggle')).toBe('menu');
    expect(nextMenuView('menu', 'toggle')).toBe('closed');
    expect(nextMenuView('menu', 'dismiss')).toBe('closed');
    expect(nextMenuView('closed', 'dismiss')).toBe('closed');
  });
});

describe('isDeliberateTap', () => {
  const down = { id: 1, x: 100, y: 100, t: 0 };
  it('accepts a short, still press', () => {
    expect(isDeliberateTap(down, { id: 1, x: 105, y: 103, t: 120 })).toBe(true);
  });
  it('refuses a slide, a held press, another pointer and no press', () => {
    expect(isDeliberateTap(down, { id: 1, x: 120, y: 100, t: 120 })).toBe(
      false
    );
    expect(isDeliberateTap(down, { id: 1, x: 100, y: 100, t: 900 })).toBe(
      false
    );
    expect(isDeliberateTap(down, { id: 2, x: 100, y: 100, t: 50 })).toBe(false);
    expect(isDeliberateTap(null, { id: 1, x: 100, y: 100, t: 50 })).toBe(false);
  });
});

describe('visibleMenuRows', () => {
  it('splits shown items into normal and debug, leaving out hidden and throwing ones', () => {
    const rows = visibleMenuRows([
      item({ id: 'a' }),
      item({ id: 'b', visible: () => false }),
      item({ id: 'c', group: 'debug' }),
      item({
        id: 'd',
        visible: () => {
          throw new Error('broken');
        },
      }),
    ]);
    expect(rows.normal.map((r) => r.id)).toEqual(['a']);
    expect(rows.debug.map((r) => r.id)).toEqual(['c']);
  });
});

describe('pillHeightLimit', () => {
  const base = {
    pillTop: 16,
    pillLeft: 16,
    pillRight: 290,
    viewportHeight: 844,
  };
  it('stops a gap above a control in the pill band', () => {
    expect(
      pillHeightLimit({
        ...base,
        keepOut: [{ top: 780, left: 16, right: 150 }],
      })
    ).toBe(780 - KEEP_OUT_GAP_PX - 16);
  });
  it('ignores a control outside the band and uses the viewport bottom', () => {
    expect(
      pillHeightLimit({
        ...base,
        keepOut: [{ top: 300, left: 300, right: 400 }],
      })
    ).toBe(844 - VIEWPORT_GAP_PX - 16);
  });
  it('never goes under the minimum', () => {
    expect(
      pillHeightLimit({ ...base, keepOut: [{ top: 40, left: 0, right: 400 }] })
    ).toBe(MIN_PILL_HEIGHT_PX);
  });
});

describe('createHudOverflowMenu', () => {
  let menu: HudOverflowMenu;
  let items: HudMenuItem[];
  let recording = false;
  const pill = () => document.getElementById('hud-pill')!;
  const dots = () =>
    document.getElementById('btn-hud-more') as HTMLButtonElement;

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="hud"><div id="hud-pill" class="hud-pill">
        <div class="hud-pill-head"><div id="status">Status</div></div>
        <div id="hud-info"></div>
      </div></div>
      <button id="btn-stop">Stop</button>`;
    items = [
      item({ id: 'action-a', label: 'Action A' }),
      item({ id: 'debug', label: 'Debug', group: 'debug', icon: 'sliders' }),
    ];
    recording = false;
    menu = createHudOverflowMenu({
      pill: pill(),
      head: pill().querySelector('.hud-pill-head')!,
      info: document.getElementById('hud-info')!,
      status: document.getElementById('status')!,
      items,
      isRecording: () => recording,
      keepOut: () => [document.getElementById('btn-stop')!],
    });
  });
  afterEach(() => menu.dispose());

  it('adds the dots with their aria state and opens and closes on them', () => {
    // A disclosure of plain buttons, not an ARIA menu.
    expect(dots().hasAttribute('aria-haspopup')).toBe(false);
    expect(
      document.querySelector('[role="menu"], [role="menuitem"]')
    ).toBeNull();
    expect(pill().classList.contains('has-more')).toBe(true);
    dots().click(); // a keyboard click (detail 0)
    expect(menu.view()).toBe('menu');
    expect(dots().getAttribute('aria-expanded')).toBe('true');
    expect(pill().classList.contains('is-menu')).toBe(true);
    dots().click();
    expect(menu.view()).toBe('closed');
    expect(dots().getAttribute('aria-expanded')).toBe('false');
  });

  // Why: a palm brushing the dots, or a scroll that started there, must not
  // open the menu; only a press judged deliberate at pointerup toggles.
  it('ignores a pointer click whose press slid', () => {
    const down = new MouseEvent('pointerdown', { clientX: 10, clientY: 10 });
    const up = new MouseEvent('pointerup', { clientX: 40, clientY: 10 });
    dots().dispatchEvent(down);
    dots().dispatchEvent(up);
    dots().dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(menu.view()).toBe('closed');

    dots().dispatchEvent(
      new MouseEvent('pointerdown', { clientX: 10, clientY: 10 })
    );
    dots().dispatchEvent(
      new MouseEvent('pointerup', { clientX: 12, clientY: 11 })
    );
    dots().dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(menu.view()).toBe('menu');
  });

  // Why: without any visible entry (normal sessions without `?debug=1`),
  // the dots must stay hidden and opening the menu must be a no-op, while
  // the pill still keeps its height cap and `--hud-pill-bottom` tracking.
  it('hides the dots when no item is visible and shows them once one is', () => {
    menu.dispose();
    let visible = false;
    menu = createHudOverflowMenu({
      pill: pill(),
      head: pill().querySelector('.hud-pill-head')!,
      info: document.getElementById('hud-info')!,
      status: document.getElementById('status')!,
      items: [
        item({
          id: 'alignment-debug',
          group: 'debug',
          visible: () => visible,
        }),
      ],
      isRecording: () => false,
      keepOut: () => [],
    });
    expect(pill().classList.contains('has-more')).toBe(false);
    expect(dots().hidden).toBe(true);
    menu.open();
    expect(menu.view()).toBe('closed');

    visible = true;
    menu.layout();
    expect(pill().classList.contains('has-more')).toBe(true);
    expect(dots().hidden).toBe(false);
    menu.open();
    expect(menu.view()).toBe('menu');

    visible = false;
    menu.layout();
    expect(menu.view()).toBe('closed');
    expect(pill().classList.contains('has-more')).toBe(false);
    expect(dots().hidden).toBe(true);
  });

  it('lists the shown items with the debug group last, and the caption follows the recording', () => {
    recording = true;
    menu.open();
    const rows = [...document.querySelectorAll('.hud-menu-item')].map(
      (r) => (r as HTMLElement).dataset['item']
    );
    expect(rows).toEqual(['action-a', 'debug']);
    expect(document.querySelector('.hud-menu-group-label')?.textContent).toBe(
      'Debug'
    );
    expect(document.getElementById('hud-menu-caption')?.textContent).toBe(
      'Recording keeps running'
    );
    menu.close();
    recording = false;
    menu.open();
    expect(document.getElementById('hud-menu-caption')?.textContent).toBe(
      'More actions'
    );
  });

  // Why: the tap outside closes the menu but must still reach its target,
  // so Stop pressed while the menu is open still stops.
  it('closes on a tap outside without swallowing it, and on the status and Escape', () => {
    const onStop = vi.fn();
    document
      .getElementById('btn-stop')!
      .addEventListener('pointerdown', onStop);
    menu.open();
    document
      .getElementById('btn-stop')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(menu.view()).toBe('closed');
    expect(onStop).toHaveBeenCalledTimes(1);

    menu.open();
    document.getElementById('status')!.click();
    expect(menu.view()).toBe('closed');

    menu.open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(menu.view()).toBe('closed');
    expect(document.activeElement).toBe(dots());
  });

  it('runs a tapped item with the menu close callback', () => {
    const run = vi.fn((ctx: { close: () => void }) => {
      ctx.close();
    });
    items[0] = item({ id: 'action-a', run });
    menu.open();
    const row = document.querySelector<HTMLButtonElement>(
      '[data-item="action-a"]'
    )!;
    row.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(menu.view()).toBe('closed');
  });

  // Why: folding the info rows would otherwise narrow or widen the pill, and
  // the X would move away from where the dots were. The pin stays under the
  // pill's max-width, so it fits after a rotation.
  it('pins the folded width while open and frees it on close', () => {
    vi.spyOn(pill(), 'getBoundingClientRect').mockReturnValue(
      new DOMRect(16, 16, 322, 60)
    );
    expect(pill().style.minWidth).toBe('');
    menu.open();
    expect(pill().style.minWidth).toBe('min(322px, calc(100vw - 2rem))');
    menu.close();
    expect(pill().style.minWidth).toBe('');
    menu.open();
    menu.dispose();
    expect(pill().style.minWidth).toBe('');
    menu = createHudOverflowMenu({
      pill: pill(),
      head: pill().querySelector('.hud-pill-head')!,
      info: document.getElementById('hud-info')!,
      status: document.getElementById('status')!,
      items,
      isRecording: () => false,
      keepOut: () => [],
    });
  });

  // Why: the debug panel and the open menu would stack over each other;
  // opening the menu is the moment the app closes the panel.
  it('calls onOpen once per opening, and a throwing hook does not break the menu', () => {
    menu.dispose();
    const onOpen = vi.fn(() => {
      throw new Error('boom');
    });
    menu = createHudOverflowMenu({
      pill: pill(),
      head: pill().querySelector('.hud-pill-head')!,
      info: document.getElementById('hud-info')!,
      status: document.getElementById('status')!,
      items,
      isRecording: () => false,
      keepOut: () => [],
      onOpen,
    });
    menu.open();
    expect(menu.view()).toBe('menu');
    menu.close();
    expect(onOpen).toHaveBeenCalledTimes(1);
    menu.open();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('caps the pill height and removes everything it added on dispose', () => {
    expect(pill().style.maxHeight).toMatch(/px$/);
    expect(
      document.documentElement.style.getPropertyValue('--hud-pill-bottom')
    ).toMatch(/px$/);
    menu.dispose();
    expect(
      document.documentElement.style.getPropertyValue('--hud-pill-bottom')
    ).toBe('');
    expect(document.getElementById('btn-hud-more')).toBeNull();
    expect(document.getElementById('hud-menu-drawer')).toBeNull();
    expect(pill().classList.contains('has-more')).toBe(false);
    menu = createHudOverflowMenu({
      pill: pill(),
      head: pill().querySelector('.hud-pill-head')!,
      info: document.getElementById('hud-info')!,
      status: document.getElementById('status')!,
      items,
      isRecording: () => false,
      keepOut: () => [],
    });
  });
});
