/**
 * Why these tests matter: both ways on start from a recording that may not be
 * saved anywhere else yet. Coming back must find its data, a way that fails
 * must say so and stay, and a slow one must not act on a page the person has
 * left meanwhile.
 */
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';
import { endPageReducer, selectEndPage } from '../state/end-page-slice';
import type { RecorderStore } from '../state/recorder-store';
import { navigateTo, routingReducer } from '../state/routing-slice';
import {
  handoverOffered,
  scanHandoverReducer,
} from '../state/scan-handover-slice';
import {
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  zipShared,
} from '../state/session-export-slice';
import { createEndPageActions } from './end-page-actions';

const ZIP = new Blob(['zip']);

function setup(zip: Blob | null = ZIP) {
  const store = configureStore({
    reducer: combineReducers({
      sessionExport: sessionExportReducer,
      scanHandover: scanHandoverReducer,
      endPage: endPageReducer,
      routing: routingReducer,
    }),
  });
  store.dispatch(navigateTo('summary'));
  store.dispatch(packagingStarted({ sessionName: 'r', zipFilename: 'r.zip' }));
  store.dispatch(
    packagingSucceeded({ zipSizeBytes: 3, zipFileCount: 1, qrAnchors: [] })
  );
  const calls: string[] = [];
  const note = (name: string) => () => void calls.push(name);
  const replay = {
    startReplayOfZip: vi.fn((_zip: Blob) => {
      calls.push('start');
      return Promise.resolve(true);
    }),
    setIsReplayMode: vi.fn(),
    leave: vi.fn(note('leave')),
  };
  const begin = vi.fn((): Promise<string | null> => Promise.resolve('id-1'));
  const leaveFor = vi.fn();
  const showWayBack = vi.fn();
  const actions = createEndPageActions({
    getStore: () => store as unknown as RecorderStore,
    replay,
    scanHandOver: { begin },
    keptZipOf: (name) => (name === 'r' ? zip : null),
    clearArScene: note('clear'),
    pushReplay: note('push'),
    showWayBack,
    updateStatus: vi.fn(),
    leaveFor,
  });
  const replayState = () => selectEndPage(store.getState()).replay;
  return {
    store,
    calls,
    replay,
    begin,
    leaveFor,
    showWayBack,
    actions,
    replayState,
  };
}

describe('showIn3d', () => {
  it('plays exactly this zip, and the way back leaves its data alone', async () => {
    const t = setup();
    const before = t.store.getState().sessionExport;
    const shown = t.actions.showIn3d();
    expect(t.replayState()).toBe('opening');
    await t.actions.showIn3d();
    await shown;
    expect(t.replay.startReplayOfZip).toHaveBeenCalledExactlyOnceWith(ZIP);
    // The old markers go first: the replay draws with the same ones.
    expect(t.calls).toEqual(['clear', 'start', 'push']);
    expect(t.replayState()).toBe('idle');
    expect(t.showWayBack).toHaveBeenLastCalledWith(true);

    t.actions.backFrom3d();
    expect(t.calls.at(-1)).toBe('leave');
    expect(t.showWayBack).toHaveBeenLastCalledWith(false);
    expect(t.store.getState().sessionExport).toBe(before);
  });

  // Why: a scene that broke half way would lie under the page for good.
  it.each([
    ['the recording cannot be opened', ZIP],
    ['the page no longer holds the zip', null],
  ])('stays and says so when %s', async (_why, zip) => {
    const t = setup(zip);
    t.replay.startReplayOfZip.mockResolvedValue(false);
    await t.actions.showIn3d();
    expect(t.replayState()).toBe('failed');
    expect(t.replay.leave).toHaveBeenCalledOnce();
    expect(t.calls).not.toContain('push');
  });

  // Why: a big recording loads for seconds. Its picture must not come up over
  // the start page, or over the next recording.
  it('ends the replay when the page was left while it was loading', async () => {
    const t = setup();
    const shown = t.actions.showIn3d();
    t.store.dispatch(navigateTo('setup'));
    await shown;
    expect(t.replay.leave).toHaveBeenCalledOnce();
    expect(t.calls).not.toContain('push');
    expect(t.replay.setIsReplayMode).not.toHaveBeenCalled();
  });
});

describe('createSplat', () => {
  it('goes to the splat page with this scan once it is handed over', async () => {
    const t = setup();
    t.store.dispatch(handoverOffered('id-1'));
    await t.actions.createSplat();
    expect(t.leaveFor).toHaveBeenCalledExactlyOnceWith('/splat/?scan=id-1');
  });

  it('stays when the copy was refused, or the page was left meanwhile', async () => {
    const t = setup();
    t.store.dispatch(handoverOffered('id-1'));
    t.begin.mockResolvedValueOnce(null);
    await t.actions.createSplat();
    const going = t.actions.createSplat();
    t.store.dispatch(navigateTo('setup'));
    await going;
    expect(t.begin).toHaveBeenCalledTimes(2);
    expect(t.leaveFor).not.toHaveBeenCalled();
  });

  // Why: without a proven file there is nothing to hand over; only a zip that
  // was shared can be chosen on the splat page.
  it('asks for the shared file where there is no copy', async () => {
    const t = setup();
    await t.actions.createSplat();
    expect(t.leaveFor).not.toHaveBeenCalled();
    t.store.dispatch(zipShared('r'));
    await t.actions.createSplat();
    expect(t.leaveFor).toHaveBeenCalledExactlyOnceWith('/splat/');
    expect(t.begin).not.toHaveBeenCalled();
  });
});
