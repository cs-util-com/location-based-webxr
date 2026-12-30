/**
 * The HUD's overflow menu: three dots at the end of the status pill's first
 * row unfold the pill downward into a drawer with one button, which toggles
 * the alignment debug panel. The dots show only while that panel exists
 * (`?debug=1`); without it the pill still keeps its height cap and
 * `--hud-pill-bottom` tracking.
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
 * The open state is transient UI and stays here, not in the store.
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

/**
 * The controls the open menu must never cover (ids in `index.html`): the
 * recording row, and in replay the playback row.
 */
export const HUD_MENU_KEEP_OUT_IDS: readonly string[] = [
  'btn-start',
  'btn-stop',
  'recording-indicator',
  'btn-ref-point',
  'btn-new-ref-point',
  'btn-measure',
  'map-pill',
  'replay-play-pill',
  'replay-progress',
  'btn-camera-toggle',
  'replay-map-pill',
];

export interface PressPoint {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

/** True when a pointer went down and up as one short, still press. */
export function isDeliberateTap(
  down: PressPoint | null,
  up: PressPoint
): boolean {
  if (down === null || down.id !== up.id) return false;
  const held = up.t - down.t;
  return (
    Math.hypot(up.x - down.x, up.y - down.y) <= TAP_SLOP_PX &&
    held >= 0 &&
    held <= TAP_MAX_MS
  );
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
  /** The panel the drawer's button toggles, or null without `?debug=1`. */
  readonly getDebugPanel: () => { toggle(): void } | null;
  /** Whether a recording runs, for the drawer's caption. */
  readonly isRecording: () => boolean;
  /** The controls the pill must never cover, hidden ones included. */
  readonly keepOut: () => readonly Element[];
  /** Called when the menu opens (the app closes the debug panel). */
  readonly onOpen?: () => void;
}

export interface HudOverflowMenu {
  /** Re-measures the pill's height cap and updates dots visibility. */
  layout(): void;
  dispose(): void;
}

const FILLED = 'fill="currentColor"';
const OUTLINED =
  'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

/** An icon's markup; `shapes` are drawn in a 24 x 24 box. */
const icon = (className: string, paint: string, shapes: string): string =>
  `<svg viewBox="0 0 24 24" class="${className}" aria-hidden="true" ${paint}>${shapes}</svg>`;

const DOTS_ICON = icon(
  'hud-ico-svg',
  FILLED,
  '<circle cx="12" cy="5" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="19" r="2.2"/>'
);
const CLOSE_ICON = icon(
  'hud-ico-svg',
  OUTLINED,
  '<path d="M6 6l12 12M18 6L6 18"/>'
);
const SLIDERS_ICON = icon(
  'hud-menu-ico',
  OUTLINED,
  '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'
);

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
  let open = false;

  // --- DOM -----------------------------------------------------------------
  const divider = element('span', 'hud-head-divider');
  divider.setAttribute('aria-hidden', 'true');
  const dots = element('button', 'hud-more-btn', 'btn-hud-more');
  dots.type = 'button';
  dots.setAttribute('aria-expanded', 'false');
  dots.setAttribute('aria-controls', 'hud-menu-drawer');
  dots.setAttribute('aria-label', 'More actions');
  dots.innerHTML =
    `<span class="hud-ico hud-ico-dots">${DOTS_ICON}</span>` +
    `<span class="hud-ico hud-ico-close">${CLOSE_ICON}</span>`;
  head.append(divider, dots);

  const drawer = element('div', 'hud-drawer', 'hud-menu-drawer');
  const inner = element('div', 'hud-drawer-inner');
  const body = element('div', 'hud-drawer-body');
  const caption = element('div', 'hud-drawer-caption', 'hud-menu-caption');
  // A plain button in a labelled group: the drawer is a disclosure (the dots
  // carry aria-expanded), not an ARIA menu with its arrow-key contract.
  const menu = element('div', 'hud-menu', 'hud-menu');
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', 'More actions');
  body.append(caption, menu);
  inner.append(body);
  drawer.append(inner);

  const heading = element('div', 'hud-menu-group-label');
  heading.textContent = 'Debug';
  const row = element('button', 'hud-menu-item');
  row.type = 'button';
  row.dataset['item'] = 'alignment-debug';
  row.innerHTML = `${SLIDERS_ICON}<span class="hud-menu-label">Alignment debug panel</span>`;
  menu.append(heading, row);

  // Folded, the drawer is only clipped: `inert` takes it out of the Tab order
  // and from a screen reader while closed, and lets the fold still be seen.
  drawer.toggleAttribute('inert', true);
  info.after(drawer);

  // --- Rendering -----------------------------------------------------------
  /** Shows the dots only while there is a panel to toggle; returns whether. */
  const syncDotsVisibility = (): boolean => {
    const hasPanel = deps.getDebugPanel() !== null;
    pill.classList.toggle('has-more', hasPanel);
    divider.hidden = !hasPanel;
    dots.hidden = !hasPanel;
    return hasPanel;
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

  // The folded pill ends at its info rows. Measured from those, not from
  // the pill: right after a close the drawer is still folding up over its
  // transition, and the pill would report its open height, moving the
  // summary card under the tap that closed the menu.
  const setPillBottom = (): void => {
    if (open) return;
    const bottom = Math.round(info.getBoundingClientRect().bottom);
    document.documentElement.style.setProperty(
      '--hud-pill-bottom',
      `${bottom}px`
    );
  };

  const layout = (): void => {
    if (!syncDotsVisibility() && open) {
      setOpen(false);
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
      open &&
      head.offsetHeight + info.scrollHeight + inner.scrollHeight > limit
    ) {
      pill.classList.add('compact');
    }
    setPillBottom();
  };

  function setOpen(next: boolean): void {
    if (next === open) return;
    if (next && !syncDotsVisibility()) return;
    if (next) {
      // First, because it can throw: nothing is changed for an open menu yet.
      renderCaption();
      // Open, the pill keeps its folded width: folding the info rows must not
      // narrow or widen it, or the X would move away from where the dots were.
      // Never past the pill's own max-width: a width taken in landscape must
      // still fit after turning the phone.
      const folded = pill.getBoundingClientRect().width;
      pill.style.minWidth = `min(${folded}px, calc(100vw - 2rem))`;
    } else {
      pill.style.minWidth = '';
      // An inert drawer drops the focus to the page; the dots take it.
      if (drawer.contains(document.activeElement)) dots.focus();
    }
    open = next;
    drawer.toggleAttribute('inert', !next);
    pill.classList.toggle('is-open', next);
    pill.classList.toggle('is-menu', next);
    dots.setAttribute('aria-expanded', String(next));
    dots.setAttribute('aria-label', next ? 'Close menu' : 'More actions');
    layout();
    if (next) {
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
  dots.addEventListener('pointerdown', (e) => {
    press = point(e);
    dots.classList.add('pressed');
  });
  dots.addEventListener('pointercancel', () => {
    press = null;
    dots.classList.remove('pressed');
  });
  dots.addEventListener('pointerleave', () => dots.classList.remove('pressed'));
  dots.addEventListener('pointerup', (e) => {
    dots.classList.remove('pressed');
    pressOk = isDeliberateTap(press, point(e));
    press = null;
  });
  dots.addEventListener('click', (e) => {
    const keyboard = e.detail === 0; // Enter or Space
    if (!keyboard && !pressOk) return;
    pressOk = false;
    setOpen(!open);
    if (keyboard && open) row.focus();
  });

  row.addEventListener('click', () => {
    // Closed first, so the menu and the panel never stack.
    setOpen(false);
    try {
      deps.getDebugPanel()?.toggle();
    } catch (err) {
      log.error('Toggling the alignment debug panel failed:', err);
    }
  });

  // --- Closing: one tap outside, Escape, or the status ----------------------
  const listeners = new AbortController();
  const { signal } = listeners;
  // The outside tap is NOT swallowed: a tap that lands on Stop still stops.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!pill.contains(e.target as Node | null)) setOpen(false);
    },
    { capture: true, signal }
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !open) return;
      setOpen(false);
      dots.focus();
    },
    { signal }
  );
  status.addEventListener('click', () => setOpen(false), { signal });
  window.addEventListener('resize', layout, { signal });

  // The folded pill's bottom follows its info rows as they appear.
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(setPillBottom);
  observer?.observe(pill);
  layout();

  return {
    layout,
    dispose() {
      listeners.abort();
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
}
