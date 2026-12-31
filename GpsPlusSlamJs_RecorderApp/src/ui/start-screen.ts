/**
 * Draws the start screen from the store: one list of rows, one main button,
 * and the pages of the second level. It holds no state of its own but what
 * belongs to the drawing (what was drawn last, and the short moment a
 * settled row stays before it folds into its sign).
 *
 * @see start-screen.ts.md
 */
import { selectImportedKnownAnchors } from '../state/ref-points-slice';
import type { RecorderStore } from '../state/recorder-store';
import {
  needsUnfolded,
  scanBegun,
  selectStartScreen,
  startPageClosed,
  startPageOpened,
  type StartPage,
} from '../state/start-screen-slice';
import { selectUnfinishedSheet } from '../state/unfinished-sheet-slice';
import type { RecordingOptions } from '../state/recording-options';
import { DEFAULT_SCENARIO } from '../storage/session-zip-naming';
import { getRequiredElement } from '../utils/dom-helpers';
import { fadeEnd, say, startRow } from './start-elements';
import { drawStartScene, startIcon } from './start-icons';
import {
  settledNeeds,
  startView,
  type StartAct,
  type StartNeed,
  type StartRow,
  type StartView,
} from './start-screen-model';

/** How long a row says that it is settled before it folds away. */
const SETTLED_MS = 750;
/** Something left out deserves a second look. */
const LEFT_OUT_MS = 1300;

/** What the main button and the rows start; none of them rejects. */
export interface StartScreenActions {
  openFolder(): Promise<void>;
  chooseFile(): Promise<void>;
  askPermissions(): Promise<void>;
  enterAr(): Promise<void>;
  /** Load the list of incomplete recordings again. */
  checkAgain(): void;
  reload(): void;
}

/** One page: drawn while it is open, told when it opens and closes. */
export interface StartPageView {
  readonly root: HTMLElement;
  opened?(): void;
  closed?(): void;
  draw(): void;
}

export interface StartScreenDeps {
  readonly store: RecorderStore;
  readonly readOptions: () => RecordingOptions;
  readonly actions: StartScreenActions;
  readonly pages: Readonly<Record<StartPage, StartPageView>>;
}

export interface StartScreen {
  /** Draw again after something outside the store changed (the options). */
  redraw(): void;
  destroy(): void;
}

/** The scenario the next recording is filed under. */
export function scenarioOf(
  state: ReturnType<RecorderStore['getState']>
): string {
  return state.scenario.currentScenarioName || DEFAULT_SCENARIO;
}

function rowElement(row: StartRow): HTMLElement {
  return startRow({
    name: row.name,
    text: row.text,
    mark: row.mark,
    tone: row.tone,
    ...(row.act === undefined ? {} : { act: row.act }),
    quiet: row.quiet === true,
    arrow: row.arrow === true,
  });
}

/** The place a row is drawn into; the first quiet one has a line above. */
function foldFor(root: HTMLElement, row: StartRow): HTMLElement {
  if (row.quiet && !root.querySelector('.start-rule')) {
    const rule = document.createElement('div');
    rule.className = 'start-rule';
    root.append(rule);
  }
  const fold = document.createElement('div');
  fold.className = 'start-fold';
  fold.dataset.row = row.key;
  fold.append(document.createElement('div'));
  root.append(fold);
  return fold;
}

/** The list: every row keeps its place, so that it can fold in and out. */
function rowsDrawer(root: HTMLElement): (view: StartView) => void {
  const drawn = new Map<string, { fold: HTMLElement; what: string }>();
  let mode = '';
  return (view) => {
    if (mode !== view.mode) {
      mode = view.mode;
      drawn.clear();
      root.replaceChildren();
    }
    for (const row of view.rows) {
      let entry = drawn.get(row.key);
      if (!entry) {
        entry = { fold: foldFor(root, row), what: '' };
        drawn.set(row.key, entry);
      }
      const { gone, ...shown } = row;
      entry.fold.classList.toggle('is-gone', gone);
      // A row that folds away keeps its words while it does.
      const what = JSON.stringify(shown);
      if (what === entry.what || (gone && entry.what !== '')) continue;
      entry.what = what;
      const inner = entry.fold.firstElementChild as HTMLElement;
      const focused = inner.contains(document.activeElement);
      inner.replaceChildren(rowElement(row));
      if (focused) inner.querySelector('button')?.focus();
    }
  };
}

function signsDrawer(
  head: HTMLButtonElement,
  root: HTMLElement
): (view: StartView) => void {
  let drawn = '';
  return (view) => {
    const can = view.signs.length > 0;
    head.disabled = !can;
    if (can) head.setAttribute('aria-expanded', String(view.unfolded));
    else head.removeAttribute('aria-expanded');
    const what = JSON.stringify(view.signs);
    if (what === drawn) return;
    drawn = what;
    root.replaceChildren(
      ...view.signs.map((sign) => {
        const span = document.createElement('span');
        span.className = sign.left ? 'is-left' : '';
        span.setAttribute('role', 'img');
        span.setAttribute('aria-label', sign.label);
        span.append(
          startIcon(
            sign.left ? 'dash' : sign.need === 'store' ? 'disk' : sign.need
          )
        );
        return span;
      }),
      ...(can ? [startIcon('next', 'start-turn')] : [])
    );
  };
}

/** Which needs were settled a moment ago. The first drawing starts with the
 *  settled ones folded: they were no news. */
function settling(redraw: () => void) {
  let known: ReadonlySet<StartNeed> | null = null;
  const fresh = new Set<StartNeed>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  return {
    fresh,
    note(settled: readonly StartNeed[], left: (need: StartNeed) => boolean) {
      for (const need of known === null ? [] : settled) {
        if (known?.has(need) || fresh.has(need)) continue;
        fresh.add(need);
        const timer = setTimeout(
          () => {
            timers.delete(timer);
            fresh.delete(need);
            redraw();
          },
          left(need) ? LEFT_OUT_MS : SETTLED_MS
        );
        timers.add(timer);
      }
      known = new Set(settled);
    },
    stop() {
      for (const timer of timers) clearTimeout(timer);
    },
  };
}

export function mountStartScreen(deps: StartScreenDeps): StartScreen {
  const { store, actions, pages } = deps;
  const root = getRequiredElement('setup-modal');
  const main = getRequiredElement('start-main');
  const layer = getRequiredElement('start-page');
  const title = getRequiredElement('start-title');
  const sub = getRequiredElement('start-sub');
  const about = getRequiredElement('start-about-link');
  const legal = getRequiredElement('start-legal');
  const scene = root.querySelector<SVGElement>('#start-scene');
  const headText = getRequiredElement('start-head');
  const rows = getRequiredElement('start-rows');
  const hint = getRequiredElement('start-hint');
  const go = getRequiredElement<HTMLButtonElement>('start-go');
  const drawRows = rowsDrawer(rows);
  const drawSigns = signsDrawer(
    getRequiredElement<HTMLButtonElement>('start-head-button'),
    getRequiredElement('start-signs')
  );
  const moments = settling(() => draw());
  let view: StartView | null = null;
  let shownPage: StartPage | null = null;
  let sceneMode = '';

  function switchPage(page: StartPage | null, before: StartPage | null): void {
    shownPage = page;
    layer.classList.toggle('hidden', page === null);
    main.inert = page !== null;
    for (const [name, one] of Object.entries(pages)) {
      one.root.classList.toggle('hidden', name !== page);
    }
    if (before !== null) pages[before].closed?.();
    if (page !== null) pages[page].opened?.();
  }

  function drawPage(page: StartPage | null): void {
    const before = shownPage;
    if (page !== before) switchPage(page, before);
    if (page !== null) pages[page].draw();
    if (page === before) return;
    if (page !== null) {
      onResize();
      const heading = pages[page].root.querySelector<HTMLElement>('h2');
      heading?.focus({ preventScroll: true });
    } else {
      const from = `[data-act="page:${String(before)}"]`;
      (main.querySelector<HTMLElement>(from) ?? go).focus();
    }
  }

  const isHidden = (): boolean => root.classList.contains('hidden');

  function draw(): void {
    if (isHidden()) return;
    const state = store.getState();
    const start = selectStartScreen(state);
    moments.note(
      settledNeeds(start),
      (need) =>
        need === 'place' && start.permissions?.geolocation.granted !== true
    );
    view = startView({
      start,
      unfinished: selectUnfinishedSheet(state),
      scenario: scenarioOf(state),
      refPoints: selectImportedKnownAnchors(state.refPoints).length,
      options: deps.readOptions(),
      justSettled: moments.fresh,
    });
    if (scene && sceneMode !== view.mode) {
      sceneMode = view.mode;
      drawStartScene(scene, view.mode);
    }
    main.classList.toggle('is-dark', view.dark);
    main.classList.toggle('is-first', view.first);
    say(title, view.title);
    say(sub, view.sub);
    sub.hidden = view.sub === '';
    about.hidden = !view.about;
    legal.hidden = view.about;
    say(headText, view.head);
    drawSigns(view);
    drawRows(view);
    say(hint, view.hint);
    say(go, view.go);
    go.disabled = view.goDisabled;
    fadeEnd(rows);
    drawPage(start.page);
  }

  const open = (page: StartPage): void => {
    store.dispatch(startPageOpened(page));
  };
  const ACTS: Record<
    Exclude<StartAct, `page:${StartPage}`> | 'close',
    () => unknown
  > = {
    'open-folder': () => {
      open('older');
      // In the tap itself: the browser opens its dialog for a tap only.
      void actions.openFolder();
    },
    begin: () => store.dispatch(scanBegun()),
    ask: () => actions.askPermissions(),
    file: () => actions.chooseFile(),
    enter: () => actions.enterAr(),
    reload: () => actions.reload(),
    'check-again': () => actions.checkAgain(),
    unfold: () => store.dispatch(needsUnfolded(!view?.unfolded)),
    close: () => store.dispatch(startPageClosed()),
  };

  function act(name: string): void {
    if (name.startsWith('page:')) open(name.slice(5) as StartPage);
    else ACTS[name as keyof typeof ACTS]?.();
  }

  const onClick = (event: MouseEvent): void => {
    const target = event.target as Element;
    if (target === layer) return act('close');
    const button = target.closest<HTMLButtonElement>('[data-act]');
    if (!button || button.disabled) return;
    const name = button.id === 'start-go' ? view?.goAct : button.dataset.act;
    if (name !== undefined) act(name);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (isHidden()) return;
    if (selectStartScreen(store.getState()).page === null) return;
    // A question over the page takes the key first.
    if (document.querySelector('[role="alertdialog"], .uz-dialog > *')) return;
    act('close');
  };
  const onScroll = (event: Event): void => {
    const { target } = event;
    if (target instanceof HTMLElement && target.matches('.start-scroll')) {
      fadeEnd(target);
    }
  };
  const onResize = (): void => {
    for (const one of root.querySelectorAll<HTMLElement>('.start-scroll')) {
      fadeEnd(one);
    }
  };
  root.addEventListener('click', onClick);
  root.addEventListener('scroll', onScroll, true);
  // A row that folded open changed what fits.
  rows.addEventListener('transitionend', onResize);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  draw();
  const unsubscribe = store.subscribe(draw);
  // Shown again: catch up with the store, before the browser paints.
  const shown = new MutationObserver(draw);
  shown.observe(root, { attributes: true, attributeFilter: ['class'] });

  return {
    redraw: draw,
    destroy() {
      unsubscribe();
      shown.disconnect();
      moments.stop();
      root.removeEventListener('click', onClick);
      root.removeEventListener('scroll', onScroll, true);
      rows.removeEventListener('transitionend', onResize);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    },
  };
}
