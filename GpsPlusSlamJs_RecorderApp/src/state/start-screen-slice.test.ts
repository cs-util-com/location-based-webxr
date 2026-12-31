import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { PermissionCheckResult } from 'gps-plus-slam-app-framework/sensors/permission-checker';
import {
  arFailed,
  arOpening,
  folderFailed,
  folderForgotten,
  folderRead,
  folderReading,
  initialStartScreenState,
  loopClosuresIgnored,
  nextRecordingPrepared,
  notesWritten,
  olderNarrowed,
  permissionsAnswered,
  permissionsAsked,
  permissionQuestionFailed,
  permissionsRead,
  recordingChosen,
  recordingRead,
  saveFileSettled,
  scanGivenUp,
  scenarioAdded,
  scenariosFound,
  selectChosenRecording,
  selectListedRecordings,
  startPageOpened,
  startProblemShown,
  startScreenReducer,
  type RecordingSummary,
} from './start-screen-slice';

type Action = Parameters<typeof startScreenReducer>[1];
const after = (...actions: Action[]) =>
  actions.reduce(startScreenReducer, initialStartScreenState);

const tour = (
  id: number,
  more: Partial<RecordingSummary> = {}
): RecordingSummary => ({
  id,
  filename: `rec-${id}.zip`,
  recordedAt: id * 1000,
  scenario: 'park',
  cells: [],
  lacksMapData: false,
  ...more,
});

describe('the file of the next recording', () => {
  // Why this test matters: AR opens only with a chosen file. A person who
  // looks into the dialog again and leaves it must keep the first choice.
  it('keeps a chosen file when the dialog is dismissed later', () => {
    const chosen = { status: 'chosen', name: 'a.zip' } as const;
    const state = after(
      saveFileSettled(chosen),
      saveFileSettled({ status: 'cancelled' })
    );
    expect(state.saveFile).toEqual(chosen);
    expect(after(saveFileSettled({ status: 'cancelled' })).saveFile).toEqual({
      status: 'cancelled',
    });
  });

  it('takes a failure over an earlier choice', () => {
    const failed = { status: 'failed', reason: 'gone' } as const;
    expect(
      after(
        saveFileSettled({ status: 'chosen', name: 'a.zip' }),
        saveFileSettled(failed)
      ).saveFile
    ).toEqual(failed);
  });
});

describe('the permission questions', () => {
  const answer = (allMandatoryReady: boolean) =>
    permissionsAnswered({
      webxr: { supported: true, granted: true },
      allMandatoryReady,
    } as PermissionCheckResult);

  // Why this test matters: the button is off while the browser asks. An answer
  // or a failure that leaves `asking` on would keep it off for good.
  it('ends asking with every outcome, and notes what is still refused', () => {
    expect(after(permissionsAsked()).asking).toBe(true);
    expect(after(permissionsAsked(), answer(false))).toMatchObject({
      asking: false,
      stillRefused: true,
    });
    expect(
      after(permissionsAsked(), answer(false), answer(true)).stillRefused
    ).toBe(false);
    expect(after(permissionsAsked(), permissionQuestionFailed())).toMatchObject(
      { asking: false, problem: expect.stringContaining('try again') }
    );
  });

  const ar = (supported: boolean, granted: boolean | null) =>
    ({ webxr: { supported, granted } }) as PermissionCheckResult;

  // Why this test matters: the question opens AR for a moment, and any fault
  // of that moment reads as "not supported". Taken at its word, a phone that
  // can record would be told that it cannot, with no way to try again.
  it('keeps a device able to record when AR fails for the question', () => {
    const state = after(
      permissionsRead(ar(true, null)),
      permissionsAnswered(ar(false, null))
    );
    expect(state.arProbeFailed).toBe(true);
    expect(state.permissions?.webxr).toMatchObject({
      supported: true,
      granted: false,
    });
    const again = startScreenReducer(
      state,
      permissionsAnswered(ar(true, true))
    );
    expect(again).toMatchObject({ asked: true, arProbeFailed: false });
  });

  it('believes the check that a device has no AR', () => {
    const state = after(
      permissionsRead(ar(false, null)),
      permissionsAnswered(ar(false, null))
    );
    expect(state.permissions?.webxr.supported).toBe(false);
    expect(state.arProbeFailed).toBe(false);
  });

  // Why this test matters: the check also says "no AR" when AR was only slow
  // to answer, and it runs again whenever the page gets the focus. By then
  // the page has dropped the scan's surface and settings, so a late "yes"
  // offered a scan that was quietly not the one asked for.
  it('offers no recording again once the page gave it up', () => {
    const state = after(
      permissionsRead(ar(false, null)),
      scanGivenUp(),
      permissionsRead({
        ...ar(true, true),
        camera: { supported: true, granted: true },
      })
    );
    expect(state.permissions?.webxr.supported).toBe(false);
    expect(state.permissions?.camera.granted).toBe(true);
  });

  // Why this test matters: a page that never gave up must follow the check,
  // or a permission changed in the browser would need a reload.
  it('follows the check while recording is possible', () => {
    const state = after(
      permissionsRead(ar(true, null)),
      permissionsRead(ar(true, true))
    );
    expect(state.permissions?.webxr.granted).toBe(true);
  });
});

describe('the next recording', () => {
  // Why this test matters: each recording has a file of its own. One kept
  // from the last recording would be written over by the next.
  it('asks for the file again, and keeps the notes and the folder', () => {
    const state = after(
      folderReading('Walks'),
      recordingRead(tour(1)),
      folderRead(),
      notesWritten('windy'),
      saveFileSettled({ status: 'chosen', name: 'a.zip' }),
      arFailed('no session'),
      startProblemShown('something'),
      startPageOpened('older'),
      nextRecordingPrepared()
    );
    expect(state).toMatchObject({
      saveFile: { status: 'open' },
      ar: 'closed',
      arReason: '',
      problem: null,
      page: null,
      notes: 'windy',
    });
    expect(state.older.recordings).toHaveLength(1);
  });

  it('forgets the reason of a failed AR once AR is opened again', () => {
    expect(after(arFailed('no session'), arOpening())).toMatchObject({
      ar: 'opening',
      arReason: '',
    });
  });
});

describe('scenarios', () => {
  it('adds a new one once, in order', () => {
    expect(
      after(
        scenariosFound(['Quay', 'Mill']),
        scenarioAdded('Pier'),
        scenarioAdded('Pier')
      ).scenarios
    ).toEqual(['Mill', 'Pier', 'Quay']);
  });
});

describe('the opened folder', () => {
  // Why this test matters: a recording's id is its place in ONE folder. What
  // is left of the folder before would play the wrong zip.
  it('starts empty with each folder, but keeps the replay option', () => {
    const state = after(
      folderReading('A'),
      recordingRead(tour(0)),
      recordingChosen(0),
      olderNarrowed({ find: 'x', place: [0], scenario: 'park' }),
      loopClosuresIgnored(true),
      folderReading('B')
    );
    expect(state.older).toEqual({
      ...initialStartScreenState.older,
      ignoreLoopClosures: true,
      folder: { status: 'reading', name: 'B', reason: '' },
    });
  });

  // Why this test matters: without the permission its zips cannot be read, so
  // a list that stayed would offer replays that fail.
  it('is gone with its recordings once the permission is', () => {
    const { older } = after(
      folderReading('Walks'),
      recordingRead(tour(0)),
      folderRead(),
      folderForgotten()
    );
    expect(older).toEqual(initialStartScreenState.older);
  });

  it('keeps what was read when reading fails', () => {
    const { older } = after(
      folderReading('A'),
      recordingRead(tour(0)),
      folderFailed('gone')
    );
    expect(older.folder).toEqual({
      status: 'failed',
      name: 'A',
      reason: 'gone',
    });
    expect(older.recordings).toHaveLength(1);
  });
});

describe('selectListedRecordings', () => {
  const older = {
    ...initialStartScreenState.older,
    recordings: [
      tour(0, { filename: 'Mill-a.zip', recordedAt: 100, scenario: 'mill' }),
      tour(1, { filename: 'mill-b.zip', recordedAt: 300 }),
      tour(2, { filename: 'quay.zip', recordedAt: 200 }),
      tour(3, { filename: 'undated-a.zip', recordedAt: null }),
      tour(4, { filename: 'undated-b.zip', recordedAt: null }),
    ],
  };
  const ids = (more: Partial<typeof older>) =>
    selectListedRecordings({ ...older, ...more }).map((r) => r.id);

  // Why this test matters: the first one listed is what "Replay" plays, so
  // the newest must come first and one without a date last.
  it('lists the newest first, those without a date last', () => {
    expect(ids({})).toEqual([1, 2, 0, 4, 3]);
  });

  it('narrows by name, scenario and place, all at once', () => {
    expect(ids({ find: ' MILL ' })).toEqual([1, 0]);
    expect(ids({ scenario: 'park', find: 'mill' })).toEqual([1]);
    expect(ids({ place: [0, 2] })).toEqual([2, 0]);
    expect(ids({ place: [0, 2], scenario: 'mill' })).toEqual([0]);
  });

  // Why this test matters: a chosen recording that is no longer listed must
  // not be played unseen.
  it('plays the chosen one only while it is listed', () => {
    const chosen = (more: Partial<typeof older>) =>
      selectChosenRecording({ ...older, ...more })?.id ?? null;
    expect(chosen({})).toBe(1);
    expect(chosen({ chosen: 2 })).toBe(2);
    expect(chosen({ chosen: 2, find: 'mill' })).toBe(1);
    expect(chosen({ chosen: 2, find: 'nothing' })).toBeNull();
  });

  // Why this test matters: narrowing may hide recordings, never invent,
  // double or reorder them against the whole list.
  it('is always a part of the whole list, in its order', () => {
    const summary = fc.record({
      filename: fc.string({ maxLength: 6 }),
      recordedAt: fc.option(fc.integer({ min: 1, max: 5 }), { nil: null }),
      scenario: fc.constantFrom('a', 'b'),
    });
    fc.assert(
      fc.property(
        fc.array(summary, { maxLength: 8 }),
        fc.string({ maxLength: 2 }),
        fc.constantFrom('', 'a', 'b'),
        fc.option(fc.uniqueArray(fc.nat(8)), { nil: null }),
        (some, find, scenario, place) => {
          const state = {
            ...initialStartScreenState.older,
            recordings: some.map((s, id) => tour(id, s)),
          };
          const whole = selectListedRecordings(state).map((r) => r.id);
          const part = selectListedRecordings({
            ...state,
            find,
            scenario,
            place,
          }).map((r) => r.id);
          expect(whole).toHaveLength(some.length);
          expect(whole.filter((id) => part.includes(id))).toEqual(part);
        }
      )
    );
  });
});
