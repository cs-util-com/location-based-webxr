/**
 * The HUD's overflow menu: three dots at the end of the status pill's first
 * row unfold the pill downward into a drawer of extra actions (today the
 * alignment debug panel with `?debug=1`). Shown only when at least one entry
 * is visible; without one, no dots are shown while the pill keeps its height
 * cap and `--hud-pill-bottom` tracking.
 *
 * WHY IN THE PILL. A new floating button would compete with Stop, Mark Point
 * and the map pill for the thumb; the pill is already there, top left, away
 * from all of them. The pill keeps its folded width while open, so the dots
 * never move and a second tap on the same spot closes it.
 *
 * WHY A PRESS GUARD. Testers walk with the phone; a press that slides or is
 * held (a brushing palm, a scroll) must not open the menu. The press is
 * judged at pointerup but the toggle runs at click, so the re-layout never
 * lets the touch's click land on whatever moved under the finger.
 *
 * Every entry is one item in one list (`HudMenuItem`); the menu only lays
 * them out. The open state is transient UI and stays here, not in the store.
 *
 * @see hud-overflow-menu.ts.md
 */

import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('HudMenu');

/** A press that moves further than this (px) is a slide, not a tap. */
export const TAP_SLOP_PX = 12;
/** A press held longer than this (ms) is not a tap. */
export const TAP_MAX_MS = 700;
/** Space kept between the unfolded pill and a control below it (px). */
export const KEEP_OUT_GAP_PX = 8;
/** Space kept between the unfolded pill and the viewport's bottom (px). */
export const VIEWPORT_GAP_PX = 16;
/** The pill never gets shorter than this (px): the status row and a row. */
export const MIN_PILL_HEIGHT_PX = 88;

export type MenuView = 'closed' | 'menu';
/**
 * `toggle`: the dots. `dismiss`: a tap outside, Escape, or the status.
 */
export type MenuEvent = 'toggle' | 'dismiss';

/** The menu's one transition rule. */
export function nextMenuView(view: MenuView, event: MenuEvent): MenuView {
  switch (event) {
    case 'toggle':
      return view === 'closed' ? 'menu' : 'closed';
    case 'dismiss':
      return 'closed';
  }
}

export interface PressPoint {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

/** True when a pointer went down and up as one short, still press. */
export function isDeliberateTap(
  down: PressPoint | null,
  up: PressPoint,
  slopPx: number = TAP_SLOP_PX,
  maxMs: number = TAP_MAX_MS
): boolean {
  if (down === null || down.id !== up.id) return false;
  const held = up.t - down.t;
  return (
    Math.hypot(up.x - down.x, up.y - down.y) <= slopPx &&
    held >= 0 &&
    held <= maxMs
  );
}

type HudMenuIcon = 'sliders';

/** What an item's `run` can do with the menu. */
interface HudMenuRunContext {
  readonly close: () => void;
}

export interface HudMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon: HudMenuIcon;
  /** Debug items sit under their own heading, after the others. */
  readonly group?: 'debug';
  /** Read at each opening; an item that throws here is left out. */
  visible(): boolean;
  run(context: HudMenuRunContext): void | Promise<void>;
}

/** The items to show, normal ones first, then the debug group. */
export function visibleMenuRows(items: readonly HudMenuItem[]): {
  readonly normal: HudMenuItem[];
  readonly debug: HudMenuItem[];
} {
  const shown = items.filter((item) => {
    try {
      return item.visible();
    } catch (err) {
      log.warn(`Menu item ${item.id} could not say whether it shows:`, err);
      return false;
    }
  });
  return {
    normal: shown.filter((item) => item.group !== 'debug'),
    debug: shown.filter((item) => item.group === 'debug'),
  };
}

export interface RectLike {
  readonly top: number;
  readonly left: number;
  readonly right: number;
}

/**
 * The tallest the pill may get: down to the first control below it in its
 * horizontal band (less a gap), or the viewport's bottom, never under the
 * minimum.
 */
export function pillHeightLimit(input: {
  readonly pillTop: number;
  readonly pillLeft: number;
  readonly pillRight: number;
  readonly viewportHeight: number;
  readonly keepOut: readonly RectLike[];
}): number {
  let limit = input.viewportHeight - VIEWPORT_GAP_PX;
  for (const rect of input.keepOut) {
    if (rect.right > input.pillLeft && rect.left < input.pillRight) {
      limit = Math.min(limit, rect.top - KEEP_OUT_GAP_PX);
    }
  }
  return Math.max(MIN_PILL_HEIGHT_PX, Math.floor(limit - input.pillTop));
}

export interface HudOverflowMenuDeps {
  /** The status pill (`#hud-pill`). */
  readonly pill: HTMLElement;
  /** The pill's first row, which gets the dots (`.hud-pill-head`). */
  readonly head: HTMLElement;
  /** The info rows, folded away when the open drawer would not fit. */
  readonly info: HTMLElement;
  /** The status (`#status`): its tap keeps its own job and closes the menu. */
  readonly status: HTMLElement;
  readonly items: readonly HudMenuItem[];
  /** Whether a recording runs, for the drawer's caption. */
  readonly isRecording: () => boolean;
  /** The controls the pill must never cover, hidden ones included. */
  readonly keepOut: () => readonly Element[];
  /** Called when the menu opens (the app closes the debug panel). */
  readonly onOpen?: () => void;
}

export interface HudOverflowMenu {
  view(): MenuView;
  open(): void;
  close(): void;
  /** Re-measures the pill's height cap and updates dots visibility. */
  layout(): void;
  dispose(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Icon shapes, as path data and circles in a 24 x 24 box. */
const ICON_SHAPES: Record<
  HudMenuIcon | 'dots' | 'close',
  { paths: string[]; circles?: Array<[number, number, number]>; fill?: true }
> = {
  sliders: {
    paths: ['M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12'],
    circles: [
      [16, 6, 2],
      [10, 12, 2],
      [18, 18, 2],
    ],
  },
  dots: {
    paths: [],
    circles: [
      [12, 5, 2.2],
      [12, 12, 2.2],
      [12, 19, 2.2],
    ],
    fill: true,
  },
  close: { paths: ['M6 6l12 12M18 6L6 18'] },
};

function icon(
  name: keyof typeof ICON_SHAPES,
  className: string
): SVGSVGElement {
  const shape = ICON_SHAPES[name];
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', shape.fill ? 'currentColor' : 'none');
  if (!shape.fill) {
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
  }
  for (const d of shape.paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  for (const [cx, cy, r] of shape.circles ?? []) {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', String(cx));
    circle.setAttribute('cy', String(cy));
    circle.setAttribute('r', String(r));
    svg.append(circle);
  }
  return svg;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  id?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (id !== undefined) el.id = id;
  return el;
}

/** Whether a control takes space on screen now. */
const isShown = (el: Element): boolean => el.getClientRects().length > 0;

export function createHudOverflowMenu(
  deps: HudOverflowMenuDeps
): HudOverflowMenu {
  const { pill, head, info, status } = deps;
  let view: MenuView = 'closed';

  // --- DOM -----------------------------------------------------------------
  const divider = element('span', 'hud-head-divider');
  divider.setAttribute('aria-hidden', 'true');
  const dots = element('button', 'hud-more-btn', 'btn-hud-more');
  dots.type = 'button';
  dots.setAttribute('aria-expanded', 'false');
  dots.setAttribute('aria-controls', 'hud-menu-drawer');
  dots.setAttribute('aria-label', 'More actions');
  const dotsIcon = element('span', 'hud-ico hud-ico-dots');
  dotsIcon.append(icon('dots', 'hud-ico-svg'));
  const closeIcon = element('span', 'hud-ico hud-ico-close');
  closeIcon.append(icon('close', 'hud-ico-svg'));
  dots.append(dotsIcon, closeIcon);
  head.append(divider, dots);

  const drawer = element('div', 'hud-drawer', 'hud-menu-drawer');
  const inner = element('div', 'hud-drawer-inner');
  const body = element('div', 'hud-drawer-body');
  const caption = element('div', 'hud-drawer-caption', 'hud-menu-caption');
  // Plain buttons in a labelled group: the drawer is a disclosure (the dots
  // carry aria-expanded), not an ARIA menu with its arrow-key contract.
  const menu = element('div', 'hud-menu', 'hud-menu');
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', 'More actions');
  body.append(caption, menu);
  inner.append(body);
  drawer.append(inner);

  info.after(drawer);

  // --- Rendering -----------------------------------------------------------
  const hasVisibleItems = (): boolean => {
    const { normal, debug } = visibleMenuRows(deps.items);
    return normal.length > 0 || debug.length > 0;
  };

  const syncDotsVisibility = (): boolean => {
    const hasEntries = hasVisibleItems();
    pill.classList.toggle('has-more', hasEntries);
    divider.hidden = !hasEntries;
    dots.hidden = !hasEntries;
    return hasEntries;
  };

  const renderCaption = (): void => {
    caption.replaceChildren();
    if (deps.isRecording()) {
      const dot = element('span', 'hud-rec-dot');
      dot.setAttribute('aria-hidden', 'true');
      caption.append(dot, document.createTextNode('Recording keeps running'));
    } else {
      caption.textContent = 'More actions';
    }
  };

  const rowFor = (item: HudMenuItem): HTMLButtonElement => {
    const row = element('button', 'hud-menu-item');
    row.type = 'button';
    row.dataset['item'] = item.id;
    const label = element('span', 'hud-menu-label');
    label.textContent = item.label;
    row.append(icon(item.icon, 'hud-menu-ico'), label);
    return row;
  };

  const renderRows = (): void => {
    const { normal, debug } = visibleMenuRows(deps.items);
    const rows: HTMLElement[] = normal.map(rowFor);
    if (debug.length > 0) {
      const heading = element('div', 'hud-menu-group-label');
      heading.textContent = 'Debug';
      rows.push(heading, ...debug.map(rowFor));
    }
    menu.replaceChildren(...rows);
  };

  // The folded pill ends at its info rows. Measured from those, not from
  // the pill: right after a close the drawer is still folding up over its
  // transition, and the pill would report its open height, moving the
  // summary card under the tap that closed the menu.
  const setPillBottom = (): void => {
    if (view !== 'closed') return;
    const bottom = Math.round(info.getBoundingClientRect().bottom);
    document.documentElement.style.setProperty(
      '--hud-pill-bottom',
      `${bottom}px`
    );
  };

  const layout = (): void => {
    if (!syncDotsVisibility() && view !== 'closed') {
      go('dismiss');
      return;
    }
    pill.style.maxHeight = '';
    pill.classList.remove('compact');
    const rect = pill.getBoundingClientRect();
    const keepOut = deps
      .keepOut()
      .filter(isShown)
      .map((el) => el.getBoundingClientRect());
    const limit = pillHeightLimit({
      pillTop: rect.top,
      pillLeft: rect.left,
      pillRight: rect.right,
      viewportHeight: window.innerHeight,
      keepOut,
    });
    pill.style.maxHeight = `${limit}px`;
    // Too tall with the info rows? Fold them while the drawer is open (the
    // status row stays); the drawer scrolls as a last resort.
    if (
      view === 'menu' &&
      head.offsetHeight + info.scrollHeight + inner.scrollHeight > limit
    ) {
      pill.classList.add('compact');
    }
    setPillBottom();
  };

  const render = (): void => {
    const isOpen = view !== 'closed';
    pill.classList.toggle('is-open', isOpen);
    pill.classList.toggle('is-menu', view === 'menu');
    dots.setAttribute('aria-expanded', String(isOpen));
    dots.setAttribute('aria-label', isOpen ? 'Close menu' : 'More actions');
    layout();
  };

  function go(event: MenuEvent): void {
    const next = nextMenuView(view, event);
    if (next === view) return;
    if (next === 'menu' && !syncDotsVisibility()) return;
    // Open, the pill keeps its folded width: folding the info rows must not
    // narrow or widen it, or the X would move away from where the dots were.
    // Never past the pill's own max-width: a width taken in landscape must
    // still fit after turning the phone.
    if (view === 'closed') {
      const folded = pill.getBoundingClientRect().width;
      pill.style.minWidth = `min(${folded}px, calc(100vw - 2rem))`;
    } else if (next === 'closed') {
      pill.style.minWidth = '';
    }
    if (next === 'menu') {
      renderCaption();
      renderRows();
    }
    const opening = view === 'closed';
    view = next;
    render();
    if (opening) {
      try {
        deps.onOpen?.();
      } catch (err) {
        log.warn('The menu opened, but its onOpen hook failed:', err);
      }
    }
  }

  // --- The dots: a deliberate tap toggles ----------------------------------
  let press: PressPoint | null = null;
  let pressOk = false;
  const point = (e: PointerEvent): PressPoint => ({
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    t: performance.now(),
  });
  const onDotsDown = (e: PointerEvent): void => {
    press = point(e);
    dots.classList.add('pressed');
  };
  const onDotsCancel = (): void => {
    press = null;
    dots.classList.remove('pressed');
  };
  const onDotsLeave = (): void => dots.classList.remove('pressed');
  const onDotsUp = (e: PointerEvent): void => {
    dots.classList.remove('pressed');
    pressOk = isDeliberateTap(press, point(e));
    press = null;
  };
  const onDotsClick = (e: MouseEvent): void => {
    const keyboard = e.detail === 0; // Enter or Space
    if (!keyboard && !pressOk) return;
    pressOk = false;
    go('toggle');
    if (keyboard && view === 'menu') {
      menu.querySelector<HTMLElement>('.hud-menu-item')?.focus();
    }
  };
  dots.addEventListener('pointerdown', onDotsDown);
  dots.addEventListener('pointercancel', onDotsCancel);
  dots.addEventListener('pointerleave', onDotsLeave);
  dots.addEventListener('pointerup', onDotsUp);
  dots.addEventListener('click', onDotsClick);

  // --- Rows ----------------------------------------------------------------
  const context = (): HudMenuRunContext => ({
    close: () => go('dismiss'),
  });
  const onMenuClick = (e: MouseEvent): void => {
    const row = (e.target as Element | null)?.closest<HTMLButtonElement>(
      '.hud-menu-item'
    );
    if (!row) return;
    const item = deps.items.find((it) => it.id === row.dataset['item']);
    if (!item) return;
    try {
      void Promise.resolve(item.run(context())).catch((err: unknown) =>
        log.error(`Menu item ${item.id} failed:`, err)
      );
    } catch (err) {
      log.error(`Menu item ${item.id} failed:`, err);
    }
  };
  menu.addEventListener('click', onMenuClick);

  // --- Closing: one tap outside, Escape, or the status ----------------------
  // The outside tap is NOT swallowed: a tap that lands on Stop still stops.
  const onDocDown = (e: PointerEvent): void => {
    if (view === 'closed') return;
    if (e.target instanceof Node && pill.contains(e.target)) return;
    go('dismiss');
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || view === 'closed') return;
    go('dismiss');
    dots.focus();
  };
  const onStatusClick = (): void => go('dismiss');
  document.addEventListener('pointerdown', onDocDown, true);
  document.addEventListener('keydown', onKey);
  status.addEventListener('click', onStatusClick);
  window.addEventListener('resize', layout);

  // The folded pill's bottom follows its info rows as they appear.
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => setPillBottom());
  observer?.observe(pill);
  layout();

  const api: HudOverflowMenu = {
    view: () => view,
    open: () => {
      if (view === 'closed') go('toggle');
    },
    close: () => go('dismiss'),
    layout,
    dispose() {
      document.removeEventListener('pointerdown', onDocDown, true);
      document.removeEventListener('keydown', onKey);
      status.removeEventListener('click', onStatusClick);
      window.removeEventListener('resize', layout);
      observer?.disconnect();
      divider.remove();
      dots.remove();
      drawer.remove();
      pill.classList.remove('has-more', 'is-open', 'is-menu', 'compact');
      pill.style.maxHeight = '';
      pill.style.minWidth = '';
      document.documentElement.style.removeProperty('--hud-pill-bottom');
    },
  };
  return api;
}
