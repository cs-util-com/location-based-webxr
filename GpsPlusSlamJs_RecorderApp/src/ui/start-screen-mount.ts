/**
 * Puts the start screen on the page: its pages, the first visit, and the
 * drawing of the store. `main.ts` hands in what the taps do.
 *
 * @see start-screen-mount.ts.md
 */
import { startScreenOpened, type StartMode } from '../state/start-screen-slice';
import type { OlderRecordings } from './older-recordings';
import { hideSettingsModal, showSettingsModal } from './settings-modal';
import { createAboutPage } from './start-page-about';
import { createOlderPage } from './start-page-older';
import {
  createScenarioPage,
  type ScenarioPageDeps,
} from './start-page-scenario';
import {
  mountStartScreen,
  type StartPageView,
  type StartScreen,
  type StartScreenDeps,
} from './start-screen';

/** Set once this browser has shown the start screen. */
export const VISITED_KEY = 'gps-recorder-help-seen';

export interface StartScreenMountDeps
  extends
    Omit<StartScreenDeps, 'pages'>,
    Pick<ScenarioPageDeps, 'useScenario' | 'nameScenario'> {
  readonly mode: StartMode;
  readonly recordings: OlderRecordings;
  readonly replay: (id: number) => Promise<void>;
}

/** Whether this browser never showed the screen; remembers that it has now.
 *  Reading or writing the storage may throw where it is switched off: that
 *  browser is always on its first visit. */
function noteFirstVisit(): boolean {
  try {
    const first = localStorage.getItem(VISITED_KEY) !== 'true';
    if (first) localStorage.setItem(VISITED_KEY, 'true');
    return first;
  } catch {
    return true;
  }
}

/** Null on a page without the start screen's markup. */
export function mountStart(deps: StartScreenMountDeps): StartScreen | null {
  const { store, recordings } = deps;
  const about = document.getElementById('start-about');
  const scenario = document.getElementById('start-scenario');
  const older = document.getElementById('start-older');
  const settings = document.getElementById('settings-modal');
  const unfinished = document.getElementById('unfinished-sheet');
  if (!about || !scenario || !older || !settings || !unfinished) return null;
  store.dispatch(
    startScreenOpened({ mode: deps.mode, firstVisit: noteFirstVisit() })
  );
  // Settings and incomplete recordings draw themselves.
  const drawsItself = (
    root: HTMLElement,
    view: Omit<StartPageView, 'root' | 'draw'> = {}
  ): StartPageView => ({ root, draw: () => {}, ...view });
  const screen = mountStartScreen({
    store,
    readOptions: deps.readOptions,
    actions: deps.actions,
    pages: {
      about: createAboutPage(about),
      scenario: createScenarioPage(scenario, deps),
      older: createOlderPage(older, {
        store,
        recordings,
        openFolder: () => deps.actions.openFolder(),
        replay: deps.replay,
      }),
      settings: drawsItself(settings, {
        opened: showSettingsModal,
        closed: () => {
          hideSettingsModal();
          // The settings row says what was saved.
          screen.redraw();
        },
      }),
      unfinished: drawsItself(unfinished),
    },
  });
  return screen;
}
