/**
 * The controls of the measuring mode: crosshair and ring, one instruction,
 * the shutter with Undo and one quiet action, a card, and Done.
 *
 * Draws what it is given and reports presses; it knows no store.
 *
 * @see measuring-hud.ts.md
 */
import type { Advice, ShutterKind } from './advise';
import type { WalkSide } from './aim';
import type { CardAction, CardContent } from './describe';

export interface HudModel {
  readonly text: string;
  readonly detail: string;
  readonly shutter: {
    /** `done` shows a tick for the moment after a point was set. */
    readonly kind: ShutterKind | 'done';
    readonly label: string;
    /** It continues a point, so its colour says "now". */
    readonly isHot: boolean;
    /** It waits for a steady hand. */
    readonly isBusy: boolean;
  };
  readonly canUndo: boolean;
  readonly extra: Advice['extra'];
  readonly side: WalkSide | null;
  /** The parts of the ring, 0 to 1; null while no point is aimed at. */
  readonly ring: { readonly live: number; readonly locked: number } | null;
  readonly card: CardContent | null;
}

export interface HudHandlers {
  readonly onShutter: () => void;
  readonly onUndo: () => void;
  readonly onExtra: () => void;
  readonly onDone: () => void;
  readonly onCard: (action: CardAction) => void;
  /** A tap on the picture, in CSS pixels. */
  readonly onPicture: (x: number, y: number) => void;
}

export interface MeasuringHud {
  /** Null closes the mode's controls. */
  render(model: HudModel | null): void;
  /** What a press led to, as a short movement. */
  play(effect: 'shot' | 'point-set' | 'not-yet'): void;
  dispose(): void;
}

const UNDO_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true">
  <path d="M9 5 4 10l5 5M4.5 10H14a5.5 5.5 0 0 1 0 11h-3" /></svg>`;

/** The middle of the sight's drawing is the middle of the screen. */
const MARKUP = `
  <div class="ms-scrim"></div>
  <svg class="ms-sight" viewBox="-80 -80 160 160" aria-hidden="true">
    <g class="ms-ring">
      <circle class="ms-ring-shade" r="58" />
      <circle class="ms-ring-track" r="58" />
      <circle class="ms-ring-live" r="58" pathLength="1" />
      <circle class="ms-ring-locked" r="58" pathLength="1" />
    </g>
    <circle class="ms-ripple" r="58" />
    <path class="ms-cross-shade" d="M0-26V-9M0 26V9M-26 0H-9M26 0H9" />
    <path class="ms-cross" d="M0-26V-9M0 26V9M-26 0H-9M26 0H9" />
    <circle class="ms-dot-shade" r="2.6" />
    <circle class="ms-dot" r="1.3" />
  </svg>
  <svg class="ms-arrow ms-left" viewBox="0 0 40 48" aria-hidden="true">
    <path d="M26 8 10 24l16 16" /><path d="M26 8 10 24l16 16" />
  </svg>
  <svg class="ms-arrow ms-right" viewBox="0 0 40 48" aria-hidden="true">
    <path d="m14 8 16 16-16 16" /><path d="m14 8 16 16-16 16" />
  </svg>
  <div class="ms-guide text-balance" role="status">
    <strong class="ms-text"></strong><span class="ms-detail"></span>
  </div>
  <div class="ms-top">
    <span class="ms-recording" role="img" aria-label="Recording"></span>
    <button type="button" class="ms-quiet ms-done">Done</button>
  </div>
  <div class="ms-controls">
    <button type="button" class="ms-quiet ms-undo">${UNDO_ICON}Undo</button>
    <button type="button" class="ms-shutter">
      <span class="ms-disc">
        <svg class="ms-icon-done" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        <svg class="ms-icon-close" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 18 7 6l12 3-2 10z" /></svg>
        ${UNDO_ICON.replace('<svg', '<svg class="ms-icon-undo"')}
      </span>
      <span class="ms-shutter-label"></span>
    </button>
    <button type="button" class="ms-quiet ms-extra"></button>
  </div>
  <section class="ms-card" hidden></section>`;

/** @param app the element that an AR session shows over the camera. */
export function createMeasuringHud(
  app: HTMLElement,
  handlers: HudHandlers
): MeasuringHud {
  const hud = document.createElement('div');
  hud.id = 'measuring';
  hud.hidden = true;
  hud.innerHTML = MARKUP;
  // Under every control, so that a press on a button is never a tap on the
  // picture as well.
  const picture = document.createElement('div');
  picture.id = 'measuring-picture';
  picture.hidden = true;
  app.append(picture, hud);

  const get = <T extends Element = HTMLElement>(name: string): T =>
    hud.querySelector<T>(`.ms-${name}`)!;
  const parts = {
    text: get('text'),
    detail: get('detail'),
    shutter: get('shutter'),
    shutterLabel: get('shutter-label'),
    undo: get('undo'),
    extra: get('extra'),
    live: get<SVGElement>('ring-live'),
    locked: get<SVGElement>('ring-locked'),
    card: get('card'),
  };
  parts.shutter.addEventListener('click', handlers.onShutter);
  parts.undo.addEventListener('click', handlers.onUndo);
  parts.extra.addEventListener('click', handlers.onExtra);
  get('done').addEventListener('click', handlers.onDone);
  picture.addEventListener('click', (event) =>
    handlers.onPicture(event.clientX, event.clientY)
  );

  function renderShutter({ kind, label, isHot, isBusy }: HudModel['shutter']) {
    parts.shutter.dataset.kind = kind;
    parts.shutter.toggleAttribute('data-hot', isHot);
    parts.shutter.toggleAttribute('data-busy', isBusy);
    parts.shutter.setAttribute('aria-busy', String(isBusy));
    setText(parts.shutterLabel, label);
  }

  function renderSight({ ring, side }: HudModel) {
    hud.toggleAttribute('data-aiming', ring !== null);
    hud.toggleAttribute('data-full', ring?.locked === 1);
    hud.dataset.side = side ?? '';
    parts.live.style.setProperty('--part', String(ring?.live ?? 0));
    parts.locked.style.setProperty('--part', String(ring?.locked ?? 0));
  }

  const renderCard = cardRenderer(parts.card, handlers.onCard);

  return {
    render(model) {
      hud.hidden = picture.hidden = model === null;
      app.toggleAttribute('data-measuring', model !== null);
      if (!model) return;
      setText(parts.text, model.text);
      setText(parts.detail, model.detail);
      renderShutter(model.shutter);
      renderSight(model);
      // Out of sight but still in its place, so the shutter never moves.
      parts.undo.classList.toggle('ms-off', !model.canUndo);
      parts.extra.classList.toggle('ms-off', model.extra === null);
      if (model.extra) setText(parts.extra, model.extra.label);
      hud.toggleAttribute('data-card', model.card !== null);
      renderCard(model.card);
    },
    play(effect) {
      const [name, frames, options] = EFFECTS[effect];
      // jsdom and very old browsers have no `animate`.
      get<SVGElement>(name).animate?.(frames, options);
    },
    dispose() {
      app.removeAttribute('data-measuring');
      picture.remove();
      hud.remove();
    },
  };
}

type Effect = readonly [string, Keyframe[], KeyframeAnimationOptions];

const EFFECTS: Readonly<Record<'shot' | 'point-set' | 'not-yet', Effect>> = {
  shot: [
    'ring',
    [{ transform: 'scale(0.9)' }, { transform: 'none' }],
    { duration: 200 },
  ],
  'point-set': [
    'ripple',
    [
      { opacity: 1, transform: 'none', strokeWidth: 7 },
      { opacity: 1, transform: 'scale(0.16)', offset: 0.45 },
      { opacity: 0, transform: 'scale(1.15)', strokeWidth: 1 },
    ],
    { duration: 700, easing: 'ease-in-out' },
  ],
  'not-yet': [
    'sight',
    [0, -10, 10, 0].map((x) => ({ transform: `translateX(${x}px)` })),
    { duration: 260 },
  ],
};

/** A live region speaks up at every write, so only at a change. */
function setText(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function element(tag: string, className: string, text: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Draws the card again only when it says something else, so that no button
 *  goes away under a finger. */
function cardRenderer(
  card: HTMLElement,
  onCard: (action: CardAction) => void
): (content: CardContent | null) => void {
  let shown = '';
  return (content) => {
    const key = JSON.stringify(content);
    if (key === shown) return;
    shown = key;
    card.hidden = content === null;
    if (content) card.replaceChildren(...cardParts(content, onCard));
  };
}

function cardParts(
  { title, value, note, rows, buttons }: CardContent,
  onCard: (action: CardAction) => void
): HTMLElement[] {
  const press = (node: HTMLElement, action: CardAction): HTMLElement => {
    node.setAttribute('type', 'button');
    node.addEventListener('click', () => onCard(action));
    return node;
  };
  const parts = [element('h2', '', title)];
  if (value !== null) parts.push(element('p', 'ms-value', value));
  if (note) parts.push(element('p', 'ms-note', note));
  if (rows.length > 0) {
    const list = element('dl', '', '');
    for (const [name, size] of rows) {
      list.append(element('dt', '', name), element('dd', '', size));
    }
    parts.push(list);
  }
  if (buttons.length > 0) {
    const row = element('div', 'ms-row', '');
    for (const { action, label, isMain } of buttons) {
      const look = isMain ? 'ms-main' : 'ms-quiet';
      row.append(press(element('button', look, label), action));
    }
    parts.push(row);
  }
  const shut = press(element('button', 'ms-shut', '×'), 'dismiss');
  shut.setAttribute('aria-label', 'Close');
  parts.push(shut);
  return parts;
}
