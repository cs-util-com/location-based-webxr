import { describe, expect, it } from 'vitest';
import type { PermissionCheckResult } from 'gps-plus-slam-app-framework/sensors/permission-checker';
import { DEFAULT_RECORDING_OPTIONS } from '../state/recording-options';
import {
  initialStartScreenState,
  type StartScreenState,
} from '../state/start-screen-slice';
import {
  cardStatsFound,
  spaceChecked,
  unfinishedLoaded,
  unfinishedLoadFailed,
  unfinishedLoadStarted,
  unfinishedSheetReducer,
  type UnfinishedSheetState,
} from '../state/unfinished-sheet-slice';
import {
  settledNeeds,
  startView,
  type StartViewInput,
  type StartView,
} from './start-screen-model';

type Sheet = Parameters<typeof unfinishedSheetReducer>[1];
const sheet = (...actions: Sheet[]): UnfinishedSheetState =>
  actions.reduce(
    unfinishedSheetReducer,
    unfinishedSheetReducer(undefined, { type: 'x' })
  );
const CLEAN = sheet(unfinishedLoaded({ entries: [], unlisted: [] }));
const two = unfinishedLoaded({
  entries: [
    {
      scenarioName: 'park',
      sessionName: 'recording-a',
      recordedAt: 5000,
      fileName: 'a.zip',
    },
  ],
  unlisted: [
    { scenarioName: 'park', sessionName: 'recording-b', recordedAt: null },
  ],
});

const YES = { supported: true, granted: true };
const OPEN = { supported: true, granted: null };
const NO = { supported: true, granted: false };
const permissions = (
  more: Partial<PermissionCheckResult> = {}
): PermissionCheckResult => ({
  webxr: YES,
  camera: YES,
  geolocation: YES,
  orientation: YES,
  fileSystem: YES,
  allMandatoryReady: true,
  ...more,
});
/** Everything there: AR can be opened. */
const READY: StartScreenState = {
  ...initialStartScreenState,
  storage: 'ready',
  begun: true,
  permissions: permissions(),
  saveFile: { status: 'chosen', name: 'walk.zip' },
};

function view(
  start: Partial<StartScreenState> = {},
  more: Partial<StartViewInput> = {}
): StartView {
  return startView({
    start: { ...READY, ...start },
    unfinished: CLEAN,
    scenario: 'default',
    refPoints: 0,
    options: DEFAULT_RECORDING_OPTIONS,
    ...more,
  });
}
const row = (v: StartView, key: string) => {
  const found = v.rows.find((r) => r.key === key);
  if (!found) throw new Error(`no row ${key}`);
  return found;
};
const listed = (v: StartView) =>
  v.rows.filter((r) => !r.gone).map((r) => r.key);
const button = ({ go, goAct, goDisabled }: StartView) => ({
  go,
  goAct,
  goDisabled,
});

describe('the one main button', () => {
  // Why this test matters: the button walks a person through the needs in the
  // order that keeps a recording safe; AR comes last.
  it('goes from the questions over the file to AR', () => {
    const asked = view({
      permissions: permissions({ webxr: OPEN, camera: OPEN }),
      saveFile: { status: 'open' },
    });
    expect(button(asked)).toEqual({
      go: 'Allow access',
      goAct: 'ask',
      goDisabled: false,
    });
    expect(asked.hint).toBe('Your browser now asks you two short questions.');

    expect(button(view({ saveFile: { status: 'open' } }))).toEqual({
      go: 'Choose where to save',
      goAct: 'file',
      goDisabled: false,
    });
    expect(button(view())).toEqual({
      go: 'Open AR',
      goAct: 'enter',
      goDisabled: false,
    });
  });

  // Why this test matters: AR and a replay draw into the same page, so AR
  // opened while a recording is still loading would end in both at once.
  it('does not open AR while a recording is loading for a replay', () => {
    const loading = {
      goAct: 'enter',
      goDisabled: true,
      hint: 'Loading the recording.',
    };
    expect(view({ replay: 'loading' })).toMatchObject(loading);
    expect(view({ replay: 'loading', ar: 'failed' })).toMatchObject(loading);
  });

  // Why this test matters: a tap while the browser asks, or while AR opens,
  // would start the same thing twice.
  it('is off with its reason while something runs', () => {
    expect(
      view({ asking: true, permissions: permissions({ camera: OPEN }) })
    ).toMatchObject({ goDisabled: true, hint: 'Your browser asks you now.' });
    expect(view({ ar: 'opening' })).toMatchObject({
      goDisabled: true,
      hint: 'AR is opening.',
    });
    expect(view({ permissions: null })).toMatchObject({
      goDisabled: true,
      hint: 'Checking what this device can do.',
    });
    expect(view({ storage: 'opening' })).toMatchObject({ goDisabled: true });
  });

  // Why this test matters: a problem beside a button that waits would hide
  // why it waits.
  it('shows a problem only over a button that works', () => {
    expect(view({ problem: 'It broke.' }).hint).toBe('It broke.');
    expect(view({ problem: 'It broke.', ar: 'opening' }).hint).toBe(
      'AR is opening.'
    );
  });
});

describe('incomplete recordings', () => {
  // Why this test matters: the only copy of a recording may be in this
  // browser. The next one must not start before each has a decision.
  it('come before everything else, as the first row and the main button', () => {
    const held = view(
      { permissions: null, saveFile: { status: 'open' } },
      { unfinished: sheet(two) }
    );
    expect(button(held)).toEqual({
      go: 'Look at the 2 recordings',
      goAct: 'page:unfinished',
      goDisabled: false,
    });
    expect(listed(held)[0]).toBe('unfinished');
    expect(row(held, 'unfinished')).toMatchObject({
      name: '2 recordings are not safe yet',
      act: 'page:unfinished',
    });
    expect(listed(view())).not.toContain('unfinished');
  });

  // Why this test matters: a list that could not be read may hide the only
  // copy of a recording, so it holds the next one, and can be read again.
  it('hold also when the storage cannot be read', () => {
    const failed = sheet(unfinishedLoadFailed());
    const held = view({}, { unfinished: failed });
    expect(button(held)).toEqual({
      go: 'Try again',
      goAct: 'check-again',
      goDisabled: false,
    });
    expect(row(held, 'unread')).toMatchObject({
      gone: false,
      text: 'Nothing was deleted.',
    });
    const running = view(
      {},
      { unfinished: unfinishedSheetReducer(failed, unfinishedLoadStarted()) }
    );
    expect(running).toMatchObject({
      goDisabled: true,
      hint: 'Checking for incomplete zips.',
    });
  });

  // Why this test matters: the check takes a moment. AR waits for it, but
  // the questions and the file need not.
  it('hold only AR while they are being looked for', () => {
    const checking = { unfinished: sheet() };
    expect(view({}, checking)).toMatchObject({
      goAct: 'enter',
      goDisabled: true,
      hint: 'Checking for incomplete zips.',
    });
    expect(view({ saveFile: { status: 'open' } }, checking)).toMatchObject({
      goAct: 'file',
      goDisabled: false,
    });
  });

  // Why this test matters: after a recording its card is of the list before.
  // Taking that for an open decision would flash the first row for a zip that
  // is complete by now.
  it('count as being looked for while the list is loaded again', () => {
    const again = unfinishedSheetReducer(sheet(two), {
      type: 'slamApp/resetState',
    });
    const loading = unfinishedSheetReducer(again, unfinishedLoadStarted());
    expect(view({}, { unfinished: loading })).toMatchObject({
      hint: 'Checking for incomplete zips.',
      goDisabled: true,
    });
  });

  it('warn about low storage in one line', () => {
    const low = sheet(
      two,
      cardStatsFound({
        key: 'scenarios/park/recording-a',
        images: 4,
        bytes: 50 * 1024 * 1024,
      }),
      spaceChecked(100 * 1024 * 1024)
    );
    expect(row(view({}, { unfinished: low }), 'space')).toMatchObject({
      gone: false,
      name: 'Phone storage is low',
      text: expect.stringMatching(
        /^100 MB free, about .* needed to complete a zip and record 20 minutes$/
      ),
    });
    const last = sheet(
      unfinishedLoaded({ entries: [], unlisted: [] }),
      spaceChecked(100 * 1024 * 1024)
    );
    expect(row(view({}, { unfinished: last }), 'space').text).toBe(
      '100 MB free, about 600 MB needed to record 20 minutes'
    );
    expect(row(view(), 'space').gone).toBe(true);
  });
});

describe('the needs', () => {
  // Why this test matters: a recording without a position is worth nothing;
  // a scan for a splat is as good without one.
  it('insists on the location for a walk and not for a scan', () => {
    const refused = { permissions: permissions({ geolocation: NO }) };
    const walk = view(refused);
    expect(walk).toMatchObject({ go: 'Try again', goAct: 'ask' });
    expect(row(walk, 'place')).toMatchObject({
      gone: false,
      name: 'Location is blocked',
    });
    const scan = view({ ...refused, mode: 'splat' });
    expect(scan.goAct).toBe('enter');
    expect(scan.signs).toContainEqual({
      need: 'place',
      left: true,
      label: 'Location left out',
    });
  });

  // Why this test matters: indoors no position may come in time, and a
  // dismissed question reads as open again. A scan needs no position, so it
  // must not send the person back to a question they answered.
  it('asks for the location of a scan once, for a walk until it is there', () => {
    const open = { permissions: permissions({ geolocation: OPEN }) };
    expect(view({ ...open, mode: 'splat' }).goAct).toBe('ask');
    const scan = view({ ...open, mode: 'splat', asked: true });
    expect(scan.goAct).toBe('enter');
    expect(view({ ...open, asked: true }).goAct).toBe('ask');
  });

  // Why this test matters: the way out of a passing fault is another try, not
  // the site settings, where nothing is blocked.
  it('offers another try when AR did not start for the question', () => {
    const v = view({
      permissions: permissions({ webxr: NO }),
      arProbeFailed: true,
      stillRefused: true,
    });
    expect(v).toMatchObject({ go: 'Try again', goAct: 'ask' });
    expect(row(v, 'ar').name).toBe('AR did not start');
    expect(v.hint).not.toContain('blocked');
  });

  // Why this test matters: the compass only makes a recording better. A
  // refused one must not hold it.
  it('never waits for the compass', () => {
    const v = view({ permissions: permissions({ orientation: NO }) });
    expect(v.goAct).toBe('enter');
  });

  it('says what is blocked, and what this browser does not have', () => {
    const v = view({
      permissions: permissions({
        camera: { supported: false, granted: null },
        geolocation: NO,
      }),
      stillRefused: true,
    });
    expect(row(v, 'camera').name).toBe('Camera is missing');
    expect(row(v, 'place').name).toBe('Location is blocked');
    expect(v.hint).toContain('It is still blocked');
  });

  // Why this test matters: a heading that promises one obstacle above two red
  // rows sends the person to the first and leaves the second a surprise.
  it('counts what is in the way', () => {
    const one = view({ permissions: permissions({ geolocation: NO }) });
    expect(one.head).toBe('One thing is in the way');
    const two = view({
      permissions: permissions({ camera: NO, geolocation: NO }),
    });
    expect(two.head).toBe('Some things are in the way');
  });

  // Why this test matters: without the browser storage a recording has no
  // second copy. Asking on would end in a recording that cannot start.
  it('stops at a browser storage that cannot be opened', () => {
    const v = view({ storage: 'failed' });
    expect(button(v)).toEqual({
      go: 'Reload the page',
      goAct: 'reload',
      goDisabled: false,
    });
    expect(row(v, 'store')).toMatchObject({
      gone: false,
      name: 'Browser storage cannot be opened',
    });
  });

  it('says that no place was chosen, or why there is none', () => {
    const left = view({ saveFile: { status: 'cancelled' } });
    expect(row(left, 'file').name).toBe('No place chosen yet');
    expect(left.goAct).toBe('file');
    const failed = view({ saveFile: { status: 'failed', reason: 'Full.' } });
    expect(row(failed, 'file')).toMatchObject({ tone: 'no', text: 'Full.' });
    expect(failed.goAct).toBe('file');
  });

  // Why this test matters: the settled needs fold into signs to keep the list
  // calm. The file of a walk stays: it says where the walk goes, and a tap
  // changes it.
  it('folds settled needs into signs, and out again', () => {
    const v = view();
    expect(listed(v)).toEqual(['file', 'older', 'scenario', 'settings']);
    expect(row(v, 'file')).toMatchObject({
      act: 'file',
      text: 'walk.zip. Tap to change.',
    });
    expect(v.signs.map((s) => s.need)).toEqual(['ar', 'camera', 'place']);
    const out = view({ unfolded: true });
    expect(listed(out)).toEqual(
      expect.arrayContaining(['store', 'ar', 'camera', 'place'])
    );
    const fresh = view({}, { justSettled: new Set(['camera'] as const) });
    expect(listed(fresh)).toContain('camera');
  });

  it('knows which needs are settled', () => {
    expect(settledNeeds(READY)).toEqual(['ar', 'camera', 'place', 'file']);
    expect(
      settledNeeds({
        ...READY,
        permissions: null,
        saveFile: { status: 'open' },
      })
    ).toEqual([]);
  });
});

describe('AR that did not open', () => {
  // Why this test matters: the person must see why, and that the chosen file
  // is still there for the next try.
  it('says why and offers another try', () => {
    const v = view({ ar: 'failed', arReason: 'Another app uses the camera.' });
    expect(button(v)).toEqual({
      go: 'Try again',
      goAct: 'enter',
      goDisabled: false,
    });
    expect(row(v, 'ar-failed')).toMatchObject({
      gone: false,
      text: 'Another app uses the camera.',
    });
  });
});

describe('the two lists', () => {
  // Why this test matters: older recordings, the scenario and the settings
  // must be reachable in every state of the normal recorder.
  it('keep the quiet rows in the normal recorder only', () => {
    const quiet = ['older', 'scenario', 'settings'];
    expect(listed(view())).toEqual(expect.arrayContaining(quiet));
    expect(listed(view({}, { unfinished: sheet(two) }))).toEqual(
      expect.arrayContaining(quiet)
    );
    const scan = view({ mode: 'splat' });
    for (const key of quiet) {
      expect(scan.rows.map((r) => r.key)).not.toContain(key);
    }
    expect(scan.about).toBe(false);
    expect(view().about).toBe(true);
  });

  it('starts a scan with its two steps, and no question yet', () => {
    const v = view({
      mode: 'splat',
      begun: false,
      permissions: permissions({ webxr: OPEN, camera: OPEN }),
      saveFile: { status: 'open' },
    });
    expect(listed(v)).toEqual(['step1', 'step2']);
    expect(button(v)).toEqual({
      go: 'Start scanning',
      goAct: 'begin',
      goDisabled: false,
    });
  });

  it('folds the file of a scan too', () => {
    expect(listed(view({ mode: 'splat' }))).toEqual([]);
  });

  // Why this test matters: a computer cannot record, but it can replay, and
  // its settings steer the replay.
  it('offers only what a device without AR can do', () => {
    const none = {
      permissions: permissions({ webxr: { supported: false, granted: null } }),
      saveFile: { status: 'open' } as const,
    };
    const v = view(none);
    expect(listed(v)).toEqual(['noar', 'older', 'settings']);
    expect(button(v)).toEqual({
      go: 'Open recordings folder',
      goAct: 'open-folder',
      goDisabled: false,
    });
    const open = view({
      ...none,
      older: {
        ...initialStartScreenState.older,
        folder: { status: 'open', name: 'Walks', reason: '' },
      },
    });
    expect(open.goAct).toBe('page:older');
  });

  it('says what the scenario row stands for', () => {
    const words = (
      start: Partial<StartScreenState>,
      refPoints: number
    ): string => row(view(start, { refPoints }), 'scenario').text;
    expect(words({}, 0)).toBe('no reference points saved');
    expect(words({ firstVisit: true }, 0)).toBe(
      'groups walks at the same place'
    );
    expect(words({ notes: ' windy ' }, 1)).toBe(
      '1 reference point, with notes'
    );
  });
});
