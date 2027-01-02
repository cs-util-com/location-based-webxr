/**
 * Draws the four actions of the page after a recording from the store, three
 * as rows and the main one as the pinned button, and takes the page out of the
 * way while the recording is shown in 3D. What they say: `end-page-model.ts`.
 *
 * Each action is one button for good: it moves between its row and the foot,
 * so a tap always runs the action it says. Share and New recording get their
 * taps in `session-summary.ts`.
 *
 * @see end-page.ts.md
 */
import type { RoutingState } from '../state/routing-slice';
import { getRequiredElement } from '../utils/dom-helpers';
import {
  describeEndPage,
  type EndAction,
  type EndActionKey,
  type EndPageSource,
} from './end-page-model';
import { say, startRow } from './start-elements';
import type { StartIcon } from './start-icons';

/** In the order of the rows: first the two that lead on. */
const ACTIONS: readonly {
  readonly key: EndActionKey;
  readonly id: string;
  readonly icon: StartIcon;
  readonly quiet: boolean;
}[] = [
  { key: 'show3d', id: 'btn-show-3d', icon: 'ar', quiet: false },
  { key: 'splat', id: 'btn-create-splat', icon: 'depth', quiet: false },
  { key: 'share', id: 'btn-share-session', icon: 'share', quiet: true },
  { key: 'again', id: 'btn-new-recording', icon: 'camera', quiet: true },
];

interface EndPageDeps {
  /** The page records scans for a splat. */
  readonly forSplat: boolean;
  readonly onShow3d: () => void;
  readonly onCreateSplat: () => void;
}

interface EndPageStore {
  getState(): EndPageSource & { readonly routing: RoutingState };
  subscribe(listener: () => void): () => void;
}

/** Draws the actions now and on every change. Returns what ends that.
 *  @throws when the page lacks one of its elements. */
export function wireEndPage(
  store: EndPageStore,
  { forSplat, onShow3d, onCreateSplat }: EndPageDeps
): () => void {
  const panel = getRequiredElement('session-summary-panel');
  const list = getRequiredElement('summary-actions');
  const foot = getRequiredElement('summary-main');
  const wayBack = getRequiredElement('btn-replay-back');
  const hint = getRequiredElement('summary-footnote');
  const buttons = ACTIONS.map((spec) => ({
    ...spec,
    button: getRequiredElement<HTMLButtonElement>(spec.id),
  }));
  let main: EndActionKey | null = null;

  /** Puts each button into its place. Moving one drops the focus it has. */
  const place = (next: EndActionKey): void => {
    main = next;
    const focused = document.activeElement;
    for (const { key, button, icon, quiet } of buttons) {
      if (key === next) {
        button.className = 'start-go';
        button.replaceChildren();
        foot.replaceChildren(button);
        continue;
      }
      const row = startRow({ name: '', mark: icon, quiet });
      button.className = row.className;
      button.replaceChildren(...row.children);
      list.append(button);
    }
    if (focused instanceof HTMLElement && focused !== document.activeElement) {
      focused.focus({ preventScroll: true });
    }
  };

  const draw = (button: HTMLButtonElement, action: EndAction): void => {
    const name = button.querySelector<HTMLElement>('b');
    say(name ?? button, action.label);
    const text = button.querySelector<HTMLElement>('div > span');
    if (text) say(text, action.text);
    button.disabled = action.disabled;
    button.setAttribute('aria-busy', String(action.busy));
    button.classList.toggle('is-later', action.disabled);
  };

  const render = (): void => {
    const state = store.getState();
    const view = describeEndPage(state, forSplat);
    if (view.main !== main) place(view.main);
    for (const { key, button } of buttons) draw(button, view.actions[key]);
    say(hint, view.hint);

    const away = state.routing.currentScreen === 'replay';
    if (away === panel.classList.contains('is-away')) return;
    panel.classList.toggle('is-away', away);
    panel.toggleAttribute('inert', away);
    wayBack.classList.toggle('hidden', !away);
    if (!away) {
      document.getElementById('btn-show-3d')?.focus({ preventScroll: true });
    }
  };

  render();
  const taps = new AbortController();
  const onTap = (id: string, run: () => void): void =>
    getRequiredElement(id).addEventListener('click', run, {
      signal: taps.signal,
    });
  onTap('btn-show-3d', onShow3d);
  onTap('btn-create-splat', onCreateSplat);
  // The same step as the browser's own Back, so the history stays right.
  onTap('btn-replay-back', () => window.history.back());
  const unsubscribe = store.subscribe(render);
  return () => {
    unsubscribe();
    taps.abort();
  };
}
