/**
 * The start screen on the page's own markup and the recorder's own store:
 * what a tap does, what the rows and pages show, and where the focus goes.
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import type { PermissionCheckResult } from 'gps-plus-slam-app-framework/sensors/permission-checker';
import { DEFAULT_RECORDING_OPTIONS } from '../state/recording-options';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import { setImportedRefPointEntries } from '../state/ref-points-slice';
import {
  folderFailed,
  folderRead,
  folderReading,
  mapDataMoved,
  notesWritten,
  permissionsRead,
  pointsImportMoved,
  recordingRead,
  recordingsCounted,
  saveFileSettled,
  scenariosFound,
  selectStartScreen,
  startPageClosed,
  startPageOpened,
  replayLoading,
  replaySettled,
  startProblemShown,
  storageOpened,
  type RecordingSummary,
  type StartMode,
} from '../state/start-screen-slice';
import { unfinishedLoaded } from '../state/unfinished-sheet-slice';
import { loadFullIndexHtml } from '../test-utils/html-fixtures';
import type { OlderRecordings } from './older-recordings';
import type { RecordingsMap } from './recordings-map';
import { mountStart } from './start-screen-mount';

const { map, makeMap, showSettings, hideSettings } = vi.hoisted(() => {
  const map = {
    show: vi.fn(),
    showWay: vi.fn(),
    resized: vi.fn(),
    destroy: vi.fn(),
  };
  return {
    map,
    makeMap: vi.fn<
      (
        box: HTMLElement,
        onPlace: (ids: readonly number[] | null) => void
      ) => RecordingsMap | null
    >(() => map),
    showSettings: vi.fn(),
    hideSettings: vi.fn(),
  };
});
vi.mock('./recordings-map', () => ({ createRecordingsMap: makeMap }));
vi.mock('./settings-modal', () => ({
  showSettingsModal: showSettings,
  hideSettingsModal: hideSettings,
}));

const YES = { supported: true, granted: true };
const NO_AR = { supported: false, granted: null };
const allowed = (webxr: PermissionCheckResult['webxr'] = YES) =>
  permissionsRead({
    webxr,
    camera: YES,
    geolocation: YES,
    orientation: YES,
    fileSystem: YES,
    allMandatoryReady: true,
  });
const tour = (
  id: number,
  more: Partial<RecordingSummary> = {}
): RecordingSummary => ({
  id,
  filename: `rec-${id}.zip`,
  recordedAt: Date.UTC(2026, 0, id + 1),
  scenario: id === 0 ? 'mill' : 'park',
  cells: ['8b1fb46622dafff'],
  lacksMapData: false,
  ...more,
});

let store: RecorderStore;
let destroy: (() => void) | undefined;

function mount(mode: StartMode = 'record') {
  const page = new DOMParser().parseFromString(
    loadFullIndexHtml(),
    'text/html'
  );
  document.body.replaceChildren(page.getElementById('setup-modal')!);
  store = createRecorderStore({ storageBackend: new NullStorageBackend() });
  store.dispatch(storageOpened());
  store.dispatch(unfinishedLoaded({ entries: [], unlisted: [] }));
  const done = () => Promise.resolve();
  const actions = {
    openFolder: vi.fn(done),
    chooseFile: vi.fn(done),
    askPermissions: vi.fn(done),
    enterAr: vi.fn(done),
    checkAgain: vi.fn(),
    reload: vi.fn(),
  };
  const recordings = {
    read: vi.fn(done),
    entryOf: vi.fn(() => null),
    wayOf: vi.fn((id: number) => Promise.resolve([{ lat: id, lng: 8 }])),
    writeMapData: vi.fn(done),
    pause: vi.fn(),
    resume: vi.fn(),
    stop: vi.fn(),
  } satisfies OlderRecordings;
  const deps = {
    useScenario: vi.fn(done),
    nameScenario: vi.fn(),
    replay: vi.fn(done),
  };
  const screen = mountStart({
    store,
    mode,
    readOptions: () => DEFAULT_RECORDING_OPTIONS,
    actions,
    recordings,
    ...deps,
  });
  destroy = () => screen?.destroy();
  return { actions, recordings, ...deps };
}

const get = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
const go = () => get<HTMLButtonElement>('#start-go');
const start = () => selectStartScreen(store.getState());
const rowIsGone = (key: string) =>
  get(`[data-row="${key}"]`).classList.contains('is-gone');
const openPages = () =>
  [...document.querySelectorAll('#start-page > section')]
    .filter((page) => !page.classList.contains('hidden'))
    .map((page) => page.id);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  makeMap.mockReturnValue(map);
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.useRealTimers();
});

describe('the main button', () => {
  // Why this test matters: one button does each step in turn, so what a tap
  // starts must follow what the button says.
  it('starts what it says', () => {
    const { actions } = mount();
    expect(go().disabled).toBe(true);
    store.dispatch(allowed());
    expect(go().textContent).toBe('Choose where to save');
    go().click();
    expect(actions.chooseFile).toHaveBeenCalledTimes(1);

    store.dispatch(saveFileSettled({ status: 'chosen', name: 'a.zip' }));
    expect(go().textContent).toBe('Open AR');
    go().click();
    expect(actions.enterAr).toHaveBeenCalledTimes(1);
    expect(actions.chooseFile).toHaveBeenCalledTimes(1);

    // The chosen file can still be changed at its row.
    get('[data-row="file"] button').click();
    expect(actions.chooseFile).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: the browser opens its folder dialog only within
  // the tap, so the call must not wait for anything.
  it('opens the folder within the tap where nothing can be recorded', () => {
    const { actions } = mount();
    store.dispatch(allowed(NO_AR));
    go().click();
    expect(actions.openFolder).toHaveBeenCalledTimes(1);
    expect(openPages()).toEqual(['start-older']);
  });

  it('shows the incomplete recordings when they hold the next one', () => {
    mount();
    store.dispatch(allowed());
    store.dispatch(
      unfinishedLoaded({
        entries: [],
        unlisted: [
          { scenarioName: 'park', sessionName: 'rec-a', recordedAt: null },
        ],
      })
    );
    expect(rowIsGone('unfinished')).toBe(false);
    go().click();
    expect(openPages()).toEqual(['unfinished-sheet']);
  });
});

describe('the list', () => {
  // Why this test matters: a row that vanished the moment it was settled
  // would leave a person wondering what happened.
  it('keeps a need that was just settled for a moment, then folds it', () => {
    vi.useFakeTimers();
    mount('splat');
    store.dispatch({ type: 'startScreen/scanBegun' });
    store.dispatch(allowed());
    expect(rowIsGone('camera')).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(rowIsGone('camera')).toBe(true);
    expect(get('#start-signs').querySelectorAll('[role="img"]')).toHaveLength(
      3
    );

    get('#start-head-button').click();
    expect(rowIsGone('camera')).toBe(false);
    expect(get('#start-head-button').getAttribute('aria-expanded')).toBe(
      'true'
    );
  });

  // Why this test matters: a keyboard or a screen reader is on a row while
  // the store changes; a new element must not drop it to the page's start.
  it('keeps the focus on a row that is drawn again', () => {
    mount();
    store.dispatch(allowed());
    get('[data-row="scenario"] button').focus();
    store.dispatch(
      setImportedRefPointEntries([
        {
          id: 'a',
          timestamp: 0,
          rawGpsPoint: { id: 'a', latitude: 1, longitude: 2, timestamp: 0 },
        },
      ])
    );
    const row = get('[data-row="scenario"] button');
    expect(row.textContent).toContain('1 reference point');
    expect(document.activeElement).toBe(row);
  });

  // Why this test matters: a splat scan is started from another app, for one
  // purpose; settings and older recordings are not part of it.
  it('has no quiet rows and no way to the settings in a scan', () => {
    mount('splat');
    expect(document.querySelector('[data-row="settings"]')).toBeNull();
    expect(document.querySelector('[data-row="older"]')).toBeNull();
    expect(get('#start-about-link').hidden).toBe(true);
    expect(go().disabled).toBe(true);
    store.dispatch(allowed());
    expect(go().textContent).toBe('Start scanning');
  });

  // Why this test matters: the explaining lines are for someone new; in a
  // browser that forbids storage every visit is a first one, never an error.
  it('explains itself on the first visit only', () => {
    mount();
    expect(get('#start-sub').hidden).toBe(false);
    destroy?.();
    mount();
    expect(get('#start-sub').hidden).toBe(true);
    destroy?.();
    const read = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('storage is off');
      });
    mount();
    expect(get('#start-sub').hidden).toBe(false);
    read.mockRestore();
  });
});

describe('while the start screen is hidden', () => {
  const scenarioText = () => get('[data-row="scenario"]').textContent;

  // Why this test matters: the store changes many times a second during a
  // recording. Drawing a screen nobody sees costs the frames of the camera
  // picture, and moves the focus out of the controls in use.
  it('draws nothing, and is up to date when it is shown again', async () => {
    mount();
    store.dispatch(allowed());
    const root = get('#setup-modal');
    root.classList.add('hidden');
    const drawn = new MutationObserver(() => {});
    drawn.observe(root, { childList: true, subtree: true, attributes: true });
    drawn.takeRecords();
    store.dispatch(notesWritten('windy'));
    store.dispatch(startPageOpened('older'));
    expect(drawn.takeRecords()).toEqual([]);
    drawn.disconnect();

    root.classList.remove('hidden');
    await vi.waitFor(() => expect(scenarioText()).toContain('with notes'));
    expect(openPages()).toEqual(['start-older']);
  });

  // Why this test matters: a row that waits to fold has a timer, which must
  // not draw the hidden screen either, nor leave the row standing for good.
  it('lets a row that waits to fold wait until it is shown', async () => {
    vi.useFakeTimers();
    mount('splat');
    store.dispatch({ type: 'startScreen/scanBegun' });
    store.dispatch(allowed());
    get('#setup-modal').classList.add('hidden');
    vi.advanceTimersByTime(2000);
    expect(rowIsGone('camera')).toBe(false);
    get('#setup-modal').classList.remove('hidden');
    await Promise.resolve();
    expect(rowIsGone('camera')).toBe(true);
  });
});

describe('the pages', () => {
  // Why this test matters: a page is a dialog over the list: one at a time,
  // the list behind it is out of reach, and Back lands where it was opened.
  it('open one at a time and give the focus back', () => {
    mount();
    store.dispatch(allowed());
    for (const [row, page] of [
      ['older', 'start-older'],
      ['scenario', 'start-scenario'],
      ['settings', 'settings-modal'],
    ]) {
      get(`[data-row="${row}"] button`).click();
      expect(openPages()).toEqual([page]);
      expect(get('#start-main').inert).toBe(true);
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
      );
      expect(openPages()).toEqual([]);
      expect(get('#start-main').inert).toBe(false);
      expect(document.activeElement).toBe(get(`[data-row="${row}"] button`));
    }
    expect(showSettings).toHaveBeenCalledTimes(1);
    expect(hideSettings).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: on a wide screen a page is a panel over a dimmed
  // list. A tap beside it closes it as Back does; one inside must not.
  it('close with a tap beside them, not with one inside', () => {
    mount();
    store.dispatch(startPageOpened('settings'));
    get('#settings-modal').click();
    expect(openPages()).toEqual(['settings-modal']);
    get('#start-page').click();
    expect(openPages()).toEqual([]);
    expect(hideSettings).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: Escape answers the question on top, and a page
  // that closed with it would drop what is being decided.
  it('stay open while a question over them takes the key', () => {
    mount();
    store.dispatch(startPageOpened('settings'));
    const question = document.createElement('div');
    question.setAttribute('role', 'alertdialog');
    document.body.append(question);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(openPages()).toEqual(['settings-modal']);
  });

  // Why this test matters: the site must link its legal notice, which also
  // describes the error reports.
  it('hold the legal notice and the way to the settings under About', () => {
    mount();
    get('#start-about-link').click();
    expect(openPages()).toEqual(['start-about']);
    expect(
      get<HTMLAnchorElement>('[data-testid="legal-link"]').getAttribute('href')
    ).toBe('/legal/');
    get('#start-about [data-act="page:settings"]').click();
    expect(openPages()).toEqual(['settings-modal']);
    expect(get('#start-legal').hidden).toBe(true);
  });

  // Why this test matters: a scan for a splat has no page "About", and its
  // visitor must find the legal notice all the same.
  it('link the legal notice from a scan for a splat itself', () => {
    mount('splat');
    expect(get('#start-legal').hidden).toBe(false);
    expect(get('#start-legal').getAttribute('href')).toBe('/legal/');
  });
});

describe('the page "Scenario and notes"', () => {
  const pick = (name: string) => {
    const row = [
      ...document.querySelectorAll<HTMLElement>(
        '#start-scenario [role="radio"]'
      ),
    ].find((one) => one.querySelector('b')?.textContent === name);
    if (!row) throw new Error(`no scenario ${name}`);
    row.click();
  };
  const use = () => get<HTMLButtonElement>('#start-scenario > .start-go');
  const open = () => {
    const deps = mount();
    store.dispatch(scenariosFound(['mill', 'park']));
    store.dispatch(startPageOpened('scenario'));
    return deps;
  };

  // Why this test matters: an existing scenario brings its reference points,
  // so it must be loaded, not only named.
  it('loads a chosen scenario, and only with "Use this"', () => {
    const { useScenario, nameScenario } = open();
    pick('mill');
    store.dispatch(startPageClosed());
    expect(useScenario).not.toHaveBeenCalled();

    store.dispatch(startPageOpened('scenario'));
    pick('mill');
    use().click();
    expect(useScenario).toHaveBeenCalledExactlyOnceWith('mill');
    expect(nameScenario).not.toHaveBeenCalled();
    expect(openPages()).toEqual([]);
  });

  // Why this test matters: "Use this" on the scenario that is shown already
  // is a choice too, and its points may never have been read.
  it('loads the shown scenario again with "Use this"', () => {
    const { useScenario } = open();
    use().click();
    expect(useScenario).toHaveBeenCalledExactlyOnceWith('Default Scenario');
  });

  // Why this test matters: a new name must reach the store, or the recording
  // is filed under another scenario. An empty one cannot be filed at all.
  it('names a new scenario, never an empty one', () => {
    const { useScenario, nameScenario } = open();
    pick('New scenario');
    expect(use().disabled).toBe(true);
    const name = get<HTMLInputElement>('#start-scenario-name');
    expect(document.activeElement).toBe(name);
    name.value = ' Pier ';
    name.dispatchEvent(new Event('input'));
    expect(use().disabled).toBe(false);
    use().click();
    expect(nameScenario).toHaveBeenCalledExactlyOnceWith('Pier');
    expect(useScenario).not.toHaveBeenCalled();
    expect(start().scenarios).toEqual(['Pier', 'mill', 'park']);
  });

  // Why this test matters: the browser's storage takes no such folder name, so
  // the recording could not start, long after the name was typed.
  it.each(['a/b', 'a\\b', '.', '..', ' .. '])(
    'refuses the name "%s" where it is typed, and says why',
    (typed) => {
      const { nameScenario } = open();
      pick('New scenario');
      const name = get<HTMLInputElement>('#start-scenario-name');
      name.value = typed;
      name.dispatchEvent(new Event('input'));
      expect(use().disabled).toBe(true);
      expect(get('#start-scenario').textContent).toContain(
        'A name cannot have / or \\ in it, or be only a dot or two.'
      );
      use().click();
      expect(nameScenario).not.toHaveBeenCalled();
      name.value = 'v1.2 ...';
      name.dispatchEvent(new Event('input'));
      expect(use().disabled).toBe(false);
    }
  );

  // Why this test matters: the points on the screen are the ones a recording
  // is matched against. A new place has none, whatever was chosen before.
  it('starts a new scenario without the points of the one before', () => {
    open();
    store.dispatch(
      setImportedRefPointEntries([
        {
          id: 'a',
          timestamp: 0,
          rawGpsPoint: { id: 'a', latitude: 1, longitude: 2, timestamp: 0 },
        },
      ])
    );
    pick('New scenario');
    const name = get<HTMLInputElement>('#start-scenario-name');
    name.value = 'Pier';
    name.dispatchEvent(new Event('input'));
    use().click();
    expect(store.getState().refPoints.entries).toEqual([]);
  });

  // Why this test matters: a name typed as new that exists already must open
  // that scenario with its points, not a second one of the same name.
  it('takes a new name that exists as that scenario', () => {
    const { useScenario, nameScenario } = open();
    pick('New scenario');
    const name = get<HTMLInputElement>('#start-scenario-name');
    name.value = 'park';
    name.dispatchEvent(new Event('input'));
    use().click();
    expect(useScenario).toHaveBeenCalledExactlyOnceWith('park');
    expect(nameScenario).not.toHaveBeenCalled();
  });

  it('keeps the notes for the recording', () => {
    open();
    const notes = get<HTMLTextAreaElement>('#session-notes');
    notes.value = 'windy';
    use().click();
    expect(start().notes).toBe('windy');
    store.dispatch(startPageOpened('scenario'));
    expect(notes.value).toBe('windy');
  });

  // Why this test matters: after the browser data was cleared, the zips are
  // the only place that still has the reference points.
  it('offers to get reference points back while there are none', () => {
    const { actions } = open();
    get('#start-scenario [data-act="open-folder"]').click();
    expect(actions.openFolder).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: a scenario that has its points needs nothing back,
  // and for one that is not loaded yet nobody knows.
  it('does not offer it with points there, or for another scenario', () => {
    open();
    const offer = () =>
      get('#start-scenario [data-act="open-folder"]').parentElement!;
    expect(offer().hidden).toBe(false);
    pick('mill');
    expect(offer().hidden).toBe(true);
    pick('Default Scenario');
    expect(offer().hidden).toBe(false);
    store.dispatch(
      setImportedRefPointEntries([
        {
          id: 'a',
          timestamp: 0,
          rawGpsPoint: { id: 'a', latitude: 1, longitude: 2, timestamp: 0 },
        },
      ])
    );
    expect(offer().hidden).toBe(true);
  });
});

describe('the page "Older recordings"', () => {
  const page = '#start-older';
  const names = () =>
    [...document.querySelectorAll<HTMLElement>('[data-filename]')].map(
      (row) => row.dataset.filename
    );
  const button = () => get<HTMLButtonElement>('[data-testid="older-go"]');
  const read = (...tours: RecordingSummary[]) => {
    store.dispatch(folderReading('Walks'));
    store.dispatch(recordingsCounted(tours.length));
    for (const one of tours) store.dispatch(recordingRead(one));
    store.dispatch(folderRead());
  };
  const open = () => {
    const deps = mount();
    store.dispatch(allowed());
    store.dispatch(startPageOpened('older'));
    return deps;
  };

  // Why this test matters: this is the only place that opens a folder on a
  // phone with AR, and what it found must be replayable there.
  it('opens a folder, lists the newest first and replays the chosen one', () => {
    const { actions, replay } = open();
    expect(button().textContent).toBe('Open recordings folder');
    button().click();
    expect(actions.openFolder).toHaveBeenCalledTimes(1);

    read(tour(0), tour(2), tour(1));
    expect(names()).toEqual(['rec-2.zip', 'rec-1.zip', 'rec-0.zip']);
    button().click();
    expect(replay).toHaveBeenLastCalledWith(2);
    get('[data-filename="rec-0.zip"]').click();
    button().click();
    expect(replay).toHaveBeenLastCalledWith(0);
  });

  it('narrows by scenario and name, on the map too, and shows all again', () => {
    open();
    read(tour(0), tour(1), tour(2));
    const scenario = get<HTMLSelectElement>('[data-testid="older-scenario"]');
    scenario.value = 'park';
    scenario.dispatchEvent(new Event('change'));
    expect(names()).toEqual(['rec-2.zip', 'rec-1.zip']);
    expect(map.show.mock.lastCall?.[0]).toHaveLength(2);

    const find = get<HTMLInputElement>('[data-testid="older-find"]');
    find.value = 'nothing';
    find.dispatchEvent(new Event('input'));
    expect(names()).toEqual([]);
    expect(button().textContent).toBe('Show all');
    button().click();
    expect(names()).toHaveLength(3);
    expect(find.value).toBe('');
  });

  // Why this test matters: a tapped place narrows the list, but the map must
  // keep the other places, or there is no way to another one.
  it('narrows the list by a tapped place, not the map', async () => {
    const { recordings } = open();
    read(tour(0), tour(1));
    const onPlace = makeMap.mock.lastCall![1];
    onPlace([0]);
    expect(names()).toEqual(['rec-0.zip']);
    expect(map.show.mock.lastCall?.[0]).toHaveLength(2);
    expect(map.show.mock.lastCall?.[1]).toEqual([0]);
    await vi.waitFor(() =>
      expect(map.showWay).toHaveBeenLastCalledWith([{ lat: 0, lng: 8 }])
    );
    expect(recordings.wayOf).toHaveBeenLastCalledWith(0);
  });

  // Why this test matters: the page lies over the list, so a replay that did
  // not start would otherwise look like a tap that did nothing.
  it('says why a replay did not start, until another one is chosen', () => {
    open();
    read(tour(0), tour(1));
    store.dispatch(startProblemShown('It is no longer there.'));
    expect(get(page).textContent).toContain('It is no longer there.');
    get('[data-filename="rec-0.zip"]').click();
    expect(get(page).textContent).not.toContain('It is no longer there.');
  });

  // Why this test matters: a long recording loads for seconds. A button that
  // looks as before is tapped again, and would start a second replay.
  it('is busy from the tap until the replay stands or failed', () => {
    const { replay } = open();
    read(tour(0), tour(1));
    const ready = button().textContent;
    store.dispatch(replayLoading());
    expect(button().textContent).toBe('Loading the recording');
    expect(button().disabled).toBe(true);
    expect(button().getAttribute('aria-busy')).toBe('true');
    button().click();
    expect(replay).not.toHaveBeenCalled();
    store.dispatch(replaySettled());
    expect(button().textContent).toBe(ready);
    expect(button().disabled).toBe(false);
    expect(button().getAttribute('aria-busy')).toBe('false');
  });

  // Why this test matters: a slow zip must not draw its way over the one that
  // was chosen after it.
  it('drops a way that comes after another recording was chosen', async () => {
    const { recordings } = open();
    let late!: (way: { lat: number; lng: number }[]) => void;
    recordings.wayOf.mockImplementationOnce(
      () => new Promise((resolve) => (late = resolve))
    );
    read(tour(0), tour(1));
    get('[data-filename="rec-0.zip"]').click();
    await vi.waitFor(() =>
      expect(map.showWay).toHaveBeenLastCalledWith([{ lat: 0, lng: 8 }])
    );
    late([{ lat: 1, lng: 8 }]);
    await Promise.resolve();
    expect(map.showWay).toHaveBeenLastCalledWith([{ lat: 0, lng: 8 }]);
  });

  it('has no map while no recording has a position', () => {
    open();
    read(tour(0, { cells: [] }));
    expect(makeMap).not.toHaveBeenCalled();
    expect(get('[data-testid="recordings-map"]').hidden).toBe(true);
  });

  it('forwards the choice to leave out the drift corrections', () => {
    open();
    read(tour(0));
    get('#replay-ignore-loop-closures').click();
    expect(start().older.ignoreLoopClosures).toBe(true);
  });

  // Why this test matters: older zips without map data are read whole each
  // time. Writing into a person's zips happens only on a tap, and a refused
  // right must be said, with another try.
  it('writes map data on a tap alone, and says how it went', () => {
    const { recordings } = open();
    read(tour(0, { lacksMapData: true }), tour(1));
    const box = get('[data-testid="older-map-data"]');
    expect(box.textContent).toContain('into 1 older zip');
    expect(recordings.writeMapData).not.toHaveBeenCalled();
    box.querySelector('button')!.click();
    expect(recordings.writeMapData).toHaveBeenCalledTimes(1);

    store.dispatch(mapDataMoved({ kind: 'running' }));
    expect(box.textContent).toContain('Writing map data');
    expect(box.querySelector('button')).toBeNull();
    store.dispatch(mapDataMoved({ kind: 'refused' }));
    expect(box.textContent).toContain('Write access denied');
    expect(box.querySelector('button')).not.toBeNull();
    store.dispatch(mapDataMoved({ kind: 'done', written: 0, failed: 1 }));
    expect(box.textContent).toContain('1 recording could not be written');
    box.querySelector('button')!.click();
    expect(recordings.writeMapData).toHaveBeenCalledTimes(2);
    store.dispatch(mapDataMoved({ kind: 'done', written: 1, failed: 0 }));
    expect(box.textContent).toContain('Map data written');
  });

  // Why this test matters: a folder is read zip by zip. A button that is made
  // anew with each one loses the press under way and the keyboard's focus.
  it('keeps its buttons while the folder is read', () => {
    open();
    store.dispatch(folderReading('Walks'));
    store.dispatch(recordingsCounted(2));
    store.dispatch(recordingRead(tour(0, { lacksMapData: true })));
    const folder = get(`${page} [data-act="folder"]`);
    folder.focus();
    store.dispatch(recordingRead(tour(1, { lacksMapData: true })));
    store.dispatch(folderRead());
    expect(get(`${page} [data-act="folder"]`)).toBe(folder);
    expect(folder.textContent).toContain('2 recordings, 2 scenarios');
    expect(document.activeElement).toBe(folder);

    const faster = get(`${page} [data-act="map-data"]`);
    store.dispatch(pointsImportMoved({ kind: 'running', done: 1, total: 2 }));
    expect(get(`${page} [data-act="map-data"]`)).toBe(faster);
  });

  it('says how reading the folder stands, and what it ended with', () => {
    open();
    const words = () => get(page).textContent;
    store.dispatch(folderReading('Walks'));
    expect(button().disabled).toBe(true);
    store.dispatch(recordingsCounted(2));
    store.dispatch(recordingRead(tour(0)));
    expect(words()).toContain('Read 1 of 2 recordings');
    store.dispatch(folderRead());
    expect(words()).toContain('1 recording, 1 scenario');
    store.dispatch(pointsImportMoved({ kind: 'running', done: 1, total: 2 }));
    expect(words()).toContain('Reading reference points, 1 of 2 recordings');
    store.dispatch(pointsImportMoved({ kind: 'done', points: 3, zips: 2 }));
    expect(words()).toContain('3 reference points read from 2 recordings');
    store.dispatch(pointsImportMoved({ kind: 'done', points: 0, zips: 1 }));
    expect(words()).toContain(
      'Reference points are up to date, 1 recording read'
    );
    store.dispatch(pointsImportMoved({ kind: 'failed', reason: 'broken' }));
    expect(words()).toContain('Reference points could not be read: broken');
  });

  it('says that a folder is empty, or why it could not be read', () => {
    open();
    read();
    expect(get(page).textContent).toContain('No recording in this folder');
    expect(button().textContent).toBe('Open another folder');
    store.dispatch(folderFailed('It is gone.'));
    expect(get(page).textContent).toContain('The folder could not be read');
    expect(get(page).textContent).toContain('It is gone.');
    expect(button().disabled).toBe(false);
  });

  // Why this test matters: names of files and folders come from outside; as
  // markup they could run in the page.
  it('shows names from the folder as text only', () => {
    open();
    const evil = '<img src=x onerror=alert(1)>';
    read(tour(0, { filename: evil, scenario: evil, recordedAt: null }));
    expect(get(page).querySelector('img')).toBeNull();
    expect(names()).toEqual([evil]);
  });
});
