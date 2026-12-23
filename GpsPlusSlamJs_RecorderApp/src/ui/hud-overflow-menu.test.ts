// @vitest-environment jsdom
/**
 * Why these tests matter: the HUD menu is the only way to the alignment debug
 * panel under `?debug=1`. It must hide the dots without a panel, show them
 * with one, open and close with one tap (the dots, a tap outside, Escape, the
 * status), never let a slide or a held press toggle it, keep a tap outside
 * working for the control it lands on, and never grow into the bottom
 * controls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  KEEP_OUT_GAP_PX,
  MIN_PILL_HEIGHT_PX,
  VIEWPORT_GAP_PX,
  createHudOverflowMenu,
  isDeliberateTap,
  pillHeightLimit,
  type HudOverflowMenu,
  type HudOverflowMenuDeps,
} from './hud-overflow-menu';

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
  let panel: { toggle: () => void } | null;
  let recording = false;
  const pill = () => document.getElementById('hud-pill')!;
  const dots = () =>
    document.getElementById('btn-hud-more') as HTMLButtonElement;
  const drawer = () => document.getElementById('hud-menu-drawer')!;
  const row = () =>
    document.querySelector<HTMLButtonElement>('[data-item="alignment-debug"]');
  const isOpen = () => {
    const open = pill().classList.contains('is-open');
    // The state shows in four places that must never disagree.
    expect(pill().classList.contains('is-menu')).toBe(open);
    expect(dots().getAttribute('aria-expanded')).toBe(String(open));
    expect(dots().getAttribute('aria-label')).toBe(
      open ? 'Close menu' : 'More actions'
    );
    // Closed, neither Tab nor a screen reader may get into the drawer.
    expect(drawer().hasAttribute('inert')).toBe(!open);
    return open;
  };
  const mount = (over: Partial<HudOverflowMenuDeps> = {}) =>
    createHudOverflowMenu({
      pill: pill(),
      head: pill().querySelector('.hud-pill-head')!,
      info: document.getElementById('hud-info')!,
      status: document.getElementById('status')!,
      getDebugPanel: () => panel,
      isRecording: () => recording,
      keepOut: () => [document.getElementById('btn-stop')!],
      ...over,
    });

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="hud"><div id="hud-pill" class="hud-pill">
        <div class="hud-pill-head"><div id="status">Status</div></div>
        <div id="hud-info"></div>
      </div></div>
      <button id="btn-stop">Stop</button>`;
    panel = { toggle: vi.fn() };
    recording = false;
    menu = mount();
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
    expect(isOpen()).toBe(true);
    dots().click();
    expect(isOpen()).toBe(false);
  });

  // Why: a palm brushing the dots, or a scroll that started there, must not
  // open the menu; only a press judged deliberate at pointerup toggles.
  // A tap also leaves the focus alone, while Enter or Space moves it on to
  // the button the drawer revealed.
  it('ignores a pointer click whose press slid, and moves the focus only for the keyboard', () => {
    const down = new MouseEvent('pointerdown', { clientX: 10, clientY: 10 });
    const up = new MouseEvent('pointerup', { clientX: 40, clientY: 10 });
    dots().dispatchEvent(down);
    dots().dispatchEvent(up);
    dots().dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(isOpen()).toBe(false);

    dots().dispatchEvent(
      new MouseEvent('pointerdown', { clientX: 10, clientY: 10 })
    );
    dots().dispatchEvent(
      new MouseEvent('pointerup', { clientX: 12, clientY: 11 })
    );
    dots().dispatchEvent(new MouseEvent('click', { detail: 1 }));
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(document.body);

    dots().click();
    dots().click();
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(row());
  });

  // Why: without a debug panel (normal sessions without `?debug=1`), the dots
  // must stay hidden and opening the menu must be a no-op, while the pill
  // still keeps its height cap and `--hud-pill-bottom` tracking. The folded
  // drawer is only clipped, so it must be inert, or Tab would reach its
  // button (`isOpen` checks it).
  it('hides the dots without a debug panel and shows them once there is one', () => {
    menu.dispose();
    panel = null;
    const onOpen = vi.fn();
    menu = mount({ onOpen });
    expect(pill().classList.contains('has-more')).toBe(false);
    expect(dots().hidden).toBe(true);
    expect(pill().style.maxHeight).toMatch(/px$/);
    expect(
      document.documentElement.style.getPropertyValue('--hud-pill-bottom')
    ).toMatch(/px$/);
    dots().click();
    expect(isOpen()).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();

    panel = { toggle: vi.fn() };
    menu.layout();
    expect(pill().classList.contains('has-more')).toBe(true);
    expect(dots().hidden).toBe(false);
    dots().click();
    expect(isOpen()).toBe(true);

    panel = null;
    menu.layout();
    expect(isOpen()).toBe(false);
    expect(pill().classList.contains('has-more')).toBe(false);
    expect(dots().hidden).toBe(true);
  });

  // Why: the recording zip carries the session log and the revisit notes, so
  // the menu must offer no copy entries, only the debug panel.
  it('lists only the debug panel under its heading, and the caption follows the recording', () => {
    recording = true;
    dots().click();
    const list = document.getElementById('hud-menu')!;
    const entries = [...list.children].map((el) => [
      el.className,
      el.textContent,
    ]);
    expect(entries).toEqual([
      ['hud-menu-group-label', 'Debug'],
      ['hud-menu-item', 'Alignment debug panel'],
    ]);
    expect(row()).toBe(list.lastElementChild);
    const caption = document.getElementById('hud-menu-caption')!;
    expect(caption.textContent).toBe('Recording keeps running');
    expect(caption.querySelector('.hud-rec-dot')).not.toBeNull();
    dots().click();
    recording = false;
    dots().click();
    expect(caption.textContent).toBe('More actions');
    expect(caption.querySelector('.hud-rec-dot')).toBeNull();
    expect(list.children).toHaveLength(2);
  });

  // Why: the tap outside closes the menu but must still reach its target,
  // so Stop pressed while the menu is open still stops.
  it('closes on a tap outside without swallowing it, and on the status and Escape', () => {
    const onStop = vi.fn();
    document
      .getElementById('btn-stop')!
      .addEventListener('pointerdown', onStop);
    dots().click();
    document
      .getElementById('btn-stop')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(isOpen()).toBe(false);
    expect(onStop).toHaveBeenCalledTimes(1);

    dots().click();
    document.getElementById('status')!.click();
    expect(isOpen()).toBe(false);

    dots().click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(dots());
  });

  // Why this test matters: the closed drawer is inert, so a focus left in it
  // falls to the page and a keyboard user starts over from the top. A focus
  // that is elsewhere is not the menu's to move.
  it('hands the focus from its button back to the dots on close, and no other focus', () => {
    dots().click();
    expect(document.activeElement).toBe(row());
    row()!.click();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(dots());

    dots().click();
    document.getElementById('btn-stop')!.focus();
    document.getElementById('status')!.click();
    expect(isOpen()).toBe(false);
    expect(document.activeElement?.id).toBe('btn-stop');
  });

  // Why: the button's own press starts inside the pill, so it must not count
  // as a tap outside, and the menu must be closed before the panel shows, or
  // the two would stack.
  it('closes the menu, then toggles the panel, on a tap on its button', () => {
    const openAtToggle: boolean[] = [];
    panel = { toggle: () => openAtToggle.push(isOpen()) };
    dots().click();
    row()!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(isOpen()).toBe(true);
    row()!.click();
    expect(openAtToggle).toEqual([false]);
  });

  // Why: folding the info rows would otherwise narrow or widen the pill, and
  // the X would move away from where the dots were. The pin stays under the
  // pill's max-width, so it fits after a rotation.
  it('pins the folded width while open and frees it on close', () => {
    vi.spyOn(pill(), 'getBoundingClientRect').mockReturnValue(
      new DOMRect(16, 16, 322, 60)
    );
    expect(pill().style.minWidth).toBe('');
    dots().click();
    expect(pill().style.minWidth).toBe('min(322px, calc(100vw - 2rem))');
    dots().click();
    expect(pill().style.minWidth).toBe('');
    dots().click();
    menu.dispose();
    expect(pill().style.minWidth).toBe('');
  });

  // Why: the debug panel and the open menu would stack over each other;
  // opening the menu is the moment the app closes the panel.
  it('calls onOpen once per opening, and a throwing hook does not break the menu', () => {
    menu.dispose();
    const onOpen = vi.fn(() => {
      throw new Error('boom');
    });
    menu = mount({ onOpen });
    dots().click();
    expect(isOpen()).toBe(true);
    dots().click();
    expect(onOpen).toHaveBeenCalledTimes(1);
    dots().click();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('caps the pill height and removes everything it added on dispose', () => {
    expect(pill().style.maxHeight).toMatch(/px$/);
    expect(
      document.documentElement.style.getPropertyValue('--hud-pill-bottom')
    ).toMatch(/px$/);
    const before = dots();
    before.click();
    menu.dispose();
    expect(
      document.documentElement.style.getPropertyValue('--hud-pill-bottom')
    ).toBe('');
    expect(document.getElementById('btn-hud-more')).toBeNull();
    expect(document.getElementById('hud-menu-drawer')).toBeNull();
    expect(pill().className).toBe('hud-pill');
    // The page's listeners are gone too: nothing lays the pill out again.
    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.getElementById('status')!.click();
    document
      .getElementById('btn-stop')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(before.getAttribute('aria-expanded')).toBe('true');
    expect(pill().style.maxHeight).toBe('');
  });

  /** A pointer event on or beside the dots. */
  const pointer = (type: string, at: { x?: number; y?: number; id?: number }) =>
    Object.defineProperty(
      new MouseEvent(type, {
        bubbles: true,
        clientX: at.x ?? 100,
        clientY: at.y ?? 100,
      }),
      'pointerId',
      { value: at.id ?? 1 }
    );
  const pointerClick = (el: Element) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  /** One whole press on the dots: down, a wait, up, and the browser's click. */
  const press = (
    over: { dx?: number; dy?: number; heldMs?: number; upId?: number } = {}
  ) => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    dots().dispatchEvent(pointer('pointerdown', {}));
    now.mockReturnValue(1000 + (over.heldMs ?? 80));
    dots().dispatchEvent(
      pointer('pointerup', {
        x: 100 + (over.dx ?? 0),
        y: 100 + (over.dy ?? 0),
        id: over.upId ?? 1,
      })
    );
    now.mockRestore();
    pointerClick(dots());
  };
  const escape = () =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  /** Runs `act` and returns the errors that its listeners threw. */
  const errorsOf = (act: () => void): unknown[] => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    act();
    window.removeEventListener('error', onError);
    return errors;
  };

  // Why this test matters: the limits decide between a tap and a brushing
  // palm, and a limit that is off by one is not seen by hand.
  it.each([
    ['12 px sideways', { dx: 12 }, true],
    ['13 px sideways', { dx: 13 }, false],
    ['a slide of 9 px each way', { dx: 9, dy: 9 }, false],
    ['a press of 700 ms', { heldMs: 700 }, true],
    ['a press of 701 ms', { heldMs: 701 }, false],
    ['a release by another finger', { upId: 2 }, false],
  ])('judges the press on the dots: %s', (_what, over, opens) => {
    press(over);
    expect(isOpen()).toBe(opens);
    // A refused press must not cost the next one.
    if (!opens) press();
    expect(isOpen()).toBe(true);
  });

  // Why this test matters: a press that is used twice, or a click that no
  // press backs, would let a brushing palm open the menu after all.
  it('takes one click per press, and none without a finished press', () => {
    pointerClick(dots());
    expect(isOpen()).toBe(false);
    dots().dispatchEvent(pointer('pointerdown', {}));
    dots().dispatchEvent(pointer('pointercancel', {}));
    dots().dispatchEvent(pointer('pointerup', {}));
    pointerClick(dots());
    expect(isOpen()).toBe(false);
    press();
    pointerClick(dots());
    expect(isOpen()).toBe(true);
  });

  // Why this test matters: a pressed look that stays after the finger left
  // makes the dots seem stuck.
  it.each(['pointerup', 'pointercancel', 'pointerleave'])(
    'shows the dots pressed until %s',
    (end) => {
      dots().dispatchEvent(pointer('pointerdown', {}));
      expect(dots().classList.contains('pressed')).toBe(true);
      dots().dispatchEvent(pointer(end, {}));
      expect(dots().classList.contains('pressed')).toBe(false);
    }
  );

  // Why this test matters: a control outside may stop its own press from
  // bubbling, and the menu must not stay over the scene because of that; a
  // press inside the pill is no tap outside.
  it('closes on every press outside the pill and on none inside', () => {
    dots().click();
    for (const inside of ['hud-menu-caption', 'hud-info', 'status']) {
      document
        .getElementById(inside)!
        .dispatchEvent(pointer('pointerdown', {}));
    }
    expect(isOpen()).toBe(true);
    const stop = document.getElementById('btn-stop')!;
    stop.addEventListener('pointerdown', (e) => e.stopPropagation());
    stop.dispatchEvent(pointer('pointerdown', {}));
    expect(isOpen()).toBe(false);
  });

  // Why this test matters: Escape and the status have their own jobs in the
  // app, so a closed menu must neither open nor take the focus on them.
  it('leaves the status, Escape and other keys alone where they are not its own', () => {
    document.getElementById('status')!.click();
    expect(isOpen()).toBe(false);
    document.getElementById('btn-stop')!.focus();
    escape();
    expect(document.activeElement?.id).toBe('btn-stop');
    dots().click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(isOpen()).toBe(true);
  });

  // Why this test matters: a finger lands on the icon or the words, not on
  // the button itself; beside the button nothing may happen.
  it('takes a tap anywhere on its button, and nowhere else in the drawer', () => {
    const toggle = vi.fn();
    panel = { toggle };
    dots().click();
    document.querySelector<HTMLElement>('.hud-menu-group-label')!.click();
    document.getElementById('hud-menu-caption')!.click();
    expect(isOpen()).toBe(true);
    expect(toggle).not.toHaveBeenCalled();
    pointerClick(row()!.querySelector('svg')!);
    expect(isOpen()).toBe(false);
    dots().click();
    pointerClick(row()!.querySelector('.hud-menu-label')!);
    expect(isOpen()).toBe(false);
    expect(toggle).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: the app can build the panel anew or drop it while
  // the menu is open; the tap must reach the panel of now, or only close.
  it('asks for the panel at the tap', () => {
    const old = { toggle: vi.fn() };
    const now = { toggle: vi.fn() };
    panel = old;
    dots().click();
    panel = now;
    row()!.click();
    expect(now.toggle).toHaveBeenCalledTimes(1);

    dots().click();
    panel = null;
    expect(errorsOf(() => row()!.click())).toEqual([]);
    expect(isOpen()).toBe(false);
    expect(old.toggle).not.toHaveBeenCalled();
    expect(now.toggle).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: the panel can go between two layouts, and dots
  // that open an empty drawer would leave a menu without a use.
  it('opens nothing when the panel went since the last layout', () => {
    menu.dispose();
    const onOpen = vi.fn();
    menu = mount({ onOpen });
    panel = null;
    dots().click();
    expect(isOpen()).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
    expect(dots().hidden).toBe(true);
    panel = { toggle: vi.fn() };
    menu.layout();
    dots().click();
    expect(isOpen()).toBe(true);
  });

  // Why this test matters: a failing debug panel must not take the menu, or
  // the app's error overlay, down with it.
  it('stays usable after a panel that throws', () => {
    const toggle = vi.fn(() => {
      throw new Error('boom');
    });
    panel = { toggle };
    dots().click();
    expect(errorsOf(() => row()!.click())).toEqual([]);
    expect(isOpen()).toBe(false);
    dots().click();
    expect(errorsOf(() => row()!.click())).toEqual([]);
    expect(toggle).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: a menu that counts as open while its drawer never
  // unfolded would need two taps to open once the recording state reads again.
  it('stays closed when the recording state cannot be read, and opens at the next tap', () => {
    menu.dispose();
    const isRecording = vi
      .fn(() => false)
      .mockImplementationOnce(() => {
        throw new Error('boom');
      });
    menu = mount({ isRecording });
    expect(errorsOf(() => dots().click())).toEqual([new Error('boom')]);
    expect(isOpen()).toBe(false);
    dots().click();
    expect(isOpen()).toBe(true);
  });

  // Why this test matters: a width pinned by an opening that then failed has no
  // close to release it, so the folded pill could no longer shrink or grow
  // with its rows.
  it('pins no width when the recording state cannot be read', () => {
    menu.dispose();
    menu = mount({
      isRecording: () => {
        throw new Error('boom');
      },
    });
    expect(errorsOf(() => dots().click())).toEqual([new Error('boom')]);
    expect(isOpen()).toBe(false);
    expect(pill().style.minWidth).toBe('');
  });

  // Why this test matters: the app closes the debug panel in this hook, so a
  // call at a layout or a resize would close a panel the user just opened.
  it('calls onOpen with the menu open, and at nothing but an opening', () => {
    menu.dispose();
    const seen: boolean[] = [];
    menu = mount({ onOpen: () => seen.push(isOpen()) });
    expect(seen).toEqual([]);
    dots().click();
    menu.layout();
    window.dispatchEvent(new Event('resize'));
    escape();
    expect(seen).toEqual([true]);
  });

  // Why this test matters: the page is mounted more than once in tests and
  // could be in the app; what the first menu left would double the dots.
  it.each([false, true])(
    'leaves the page as it was on dispose, and lets a new menu take the place (open: %s)',
    (open) => {
      const page = () => {
        const copy = document.getElementById('hud')!.cloneNode(true) as Element;
        copy.querySelector('#hud-pill')!.removeAttribute('style');
        return copy.innerHTML;
      };
      menu.dispose();
      const before = page();
      menu = mount();
      if (open) dots().click();
      menu.dispose();
      expect(page()).toBe(before);
      menu = mount();
      expect(document.querySelectorAll('#btn-hud-more')).toHaveLength(1);
      expect(isOpen()).toBe(false);
      dots().click();
      expect(document.querySelectorAll('.hud-menu-item')).toHaveLength(1);
    }
  );

  describe('with a place on the screen', () => {
    /** Gives an element a place on the screen, or none. */
    const place = (el: Element, rect: DOMRect | null) => {
      el.getClientRects = () => (rect ? [rect] : []) as unknown as DOMRectList;
      el.getBoundingClientRect = () => rect ?? new DOMRect(0, 0, 0, 0);
    };
    const stop = () => document.getElementById('btn-stop')!;
    const info = () => document.getElementById('hud-info')!;
    const pillBottom = () =>
      document.documentElement.style.getPropertyValue('--hud-pill-bottom');

    beforeEach(() => {
      vi.stubGlobal('innerHeight', 844);
      place(pill(), new DOMRect(16, 16, 322, 60));
      place(info(), new DOMRect(16, 48, 322, 20.4));
      menu.layout();
    });
    afterEach(() => vi.unstubAllGlobals());

    // Why this test matters: a cap that counts a hidden control, or misses
    // one that reaches under the pill, folds the menu for nothing or covers
    // Stop.
    it.each<[string, DOMRect | null, string]>([
      ['a control below the pill', new DOMRect(16, 700, 100, 60), '676px'],
      ['a hidden control', null, '812px'],
      ['a control beside the pill', new DOMRect(338, 300, 60, 60), '812px'],
      ['one that reaches 1 px in', new DOMRect(337, 300, 60, 60), '276px'],
      ['one that leaves too little room', new DOMRect(16, 60, 9, 9), '88px'],
    ])('caps the pill for %s', (_what, rect, expected) => {
      place(stop(), rect);
      menu.layout();
      expect(pill().style.maxHeight).toBe(expected);
    });

    // Why this test matters: the controls change with the recording and the
    // phone turns; a cap from an old measurement would cover them.
    it('measures again at an opening and at a resize, and takes the highest control', () => {
      expect(pill().style.maxHeight).toBe('812px');
      place(stop(), new DOMRect(16, 700, 100, 60));
      dots().click();
      expect(pill().style.maxHeight).toBe('676px');
      vi.stubGlobal('innerHeight', 400);
      window.dispatchEvent(new Event('resize'));
      expect(pill().style.maxHeight).toBe('368px');

      menu.dispose();
      const higher = stop().cloneNode(true) as Element;
      place(higher, new DOMRect(200, 300, 100, 60));
      menu = mount({ keepOut: () => [higher, stop()] });
      expect(pill().style.maxHeight).toBe('276px');
    });

    // Why this test matters: the info rows are what the user reads while
    // recording; they may fold only while the menu really needs their room.
    it('folds the info rows only while the open menu does not fit', () => {
      const compact = () => pill().classList.contains('compact');
      const sizes = (infoPx: number) => {
        const set = (el: Element, key: string, value: number) =>
          Object.defineProperty(el, key, { value, configurable: true });
        set(pill().querySelector('.hud-pill-head')!, 'offsetHeight', 40);
        set(info(), 'scrollHeight', infoPx);
        set(document.querySelector('.hud-drawer-inner')!, 'scrollHeight', 100);
      };
      place(stop(), new DOMRect(16, 300, 100, 60)); // a cap of 276 px
      sizes(137);
      menu.layout();
      expect(compact()).toBe(false); // closed: never
      dots().click();
      expect(compact()).toBe(true); // 277 px in 276 px
      sizes(136);
      menu.layout();
      expect(compact()).toBe(false); // fits exactly
      sizes(137);
      menu.layout();
      expect(compact()).toBe(true);
      escape();
      expect(compact()).toBe(false);
    });

    // Why this test matters: the session summary starts under this line; a
    // line that moves with the open drawer pushes the card under the tap.
    it('tracks the bottom of the info rows while closed and stands still while open', () => {
      expect(pillBottom()).toBe('68px');
      place(info(), new DOMRect(16, 48, 322, 44.6));
      menu.layout();
      expect(pillBottom()).toBe('93px');
      dots().click();
      place(info(), new DOMRect(16, 48, 322, 90));
      menu.layout();
      expect(pillBottom()).toBe('93px');
      escape();
      expect(pillBottom()).toBe('138px');
    });

    // Why this test matters: info rows appear while recording without any
    // call to `layout()`; only the observer then moves the line. The stub
    // reports a resize for observed elements only, as a browser does, so an
    // observer that is never connected fails here.
    it('follows the info rows by itself when the pill resizes, until dispose', () => {
      const observing = new Map<Element, () => void>();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          readonly #callback: () => void;
          constructor(callback: () => void) {
            this.#callback = callback;
          }
          observe(el: Element) {
            observing.set(el, this.#callback);
          }
          disconnect() {
            observing.clear();
          }
        }
      );
      menu.dispose();
      menu = mount();
      expect(pillBottom()).toBe('68px');
      place(info(), new DOMRect(16, 48, 322, 44.6));
      observing.get(pill())?.();
      expect(pillBottom()).toBe('93px');

      menu.dispose();
      expect(observing.size).toBe(0);
    });
  });
});
