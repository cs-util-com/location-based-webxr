// @vitest-environment jsdom
/**
 * Why these tests matter: this listener decides when the app tells a server
 * where the user is, and it runs inside the dispatch that records a GPS
 * fix. It must ask rarely, say no more than the cell, and never disturb the
 * recording.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { endSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  clearLogBuffer,
  getLogBuffer,
} from 'gps-plus-slam-app-framework/utils/logger';
import {
  boundaryPointsXml,
  fakeWfs,
  isPositionRequest,
  oid,
  positionsXml,
  useNodeBlob,
  xmlResponse,
} from '../test-utils/alkis-wfs-fixtures';
import {
  createSurveyPointTestStore,
  recordFix,
  startTestRecording,
} from '../test-utils/survey-point-store';
import type { RecorderStore } from '../state/recorder-store';
import { createNwSurveyPointSource } from './alkis-wfs-source';
import { cellAt, requestBox } from './request-cell';
import type { SurveyPointSource } from './survey-point-source';
import { latLonToUtm, utmToLatLon, type LatLon } from './utm';
import { wireSurveyPointLoading } from './wire-survey-point-loading';

useNodeBlob();

/** The cell around a whole degree. */
const CELL = cellAt('nw', latLonToUtm({ lat: 51, lon: 8 }, 32));
const BOX = requestBox(CELL);
/** A place in the cell, in meters from its south-west corner. */
const inCell = (east: number, north: number): LatLon =>
  utmToLatLon({ east: BOX.minE + 50 + east, north: BOX.minN + 50 + north }, 32);

const POSITIONS = [1, 2].map((n) => ({
  id: oid('P', n),
  partOf: oid('G', n),
  east: BOX.minE + 100 + n,
  north: BOX.minN + 100,
}));
const POINTS = [1, 2].map((n) => ({ id: oid('G', n), mark: 1000 }));

let store: RecorderStore;
let dispose: () => void = () => {};
let actions: string[];

/** Lets fetches, bodies and promises settle; only timers are faked. */
async function settle(): Promise<void> {
  for (let i = 0; i < 25; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

function wire(
  fetchImpl: typeof fetch,
  sources: readonly SurveyPointSource[] = [createNwSurveyPointSource()],
  throwsAt?: string
): void {
  const dispatch: RecorderStore['dispatch'] = ((action: { type: string }) => {
    actions.push(action.type);
    const result = store.dispatch(action);
    if (action.type === throwsAt) throw new Error('broken subscriber');
    return result;
  }) as RecorderStore['dispatch'];
  dispose = wireSurveyPointLoading({
    store: { ...store, dispatch },
    sources,
    fetchImpl,
    now: () => Date.now(),
  });
}

const slice = () => store.getState().surveyPoints;

/** A fetch that never answers, and the signals it was given. */
function hangingFetch() {
  const signals: AbortSignal[] = [];
  const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
    signals.push(init!.signal!);
    return new Promise<Response>(() => {});
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, signals };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(Date.UTC(2027, 0, 1));
  clearLogBuffer();
  actions = [];
  store = createSurveyPointTestStore();
  startTestRecording(store);
});

afterEach(() => {
  dispose();
  vi.useRealTimers();
});

describe('when a request is made', () => {
  // Why: the first good fix is the trigger, and the points must reach the
  // slice.
  it('loads the points at the first good fix', async () => {
    const wfs = fakeWfs(POSITIONS, POINTS);
    wire(wfs.fetchImpl);
    await settle();
    expect(wfs.urls).toHaveLength(0);
    recordFix(store, inCell(10, 10));
    expect(slice()).toMatchObject({ phase: 'loading', cell: CELL });
    await settle();
    expect(slice().phase).toBe('ready');
    expect(slice().points.map((p) => p.id)).toEqual([oid('G', 1), oid('G', 2)]);
  });

  // Why: a coarse fix names the wrong cell, and outside the bounds the
  // server has nothing: both would give the position away for nothing.
  it('asks nothing for a bad fix, outside the bounds or without a recording', async () => {
    const wfs = fakeWfs(POSITIONS, POINTS);
    wire(wfs.fetchImpl);
    recordFix(store, inCell(10, 10), { accuracy: 101 });
    recordFix(store, inCell(10, 10), { accuracy: null });
    expect(slice().phase).toBe('idle');
    recordFix(store, { lat: 48, lon: 8 });
    expect(slice().phase).toBe('uncovered');
    store.dispatch(endSession());
    recordFix(store, inCell(10, 10));
    await settle();
    expect(wfs.urls).toHaveLength(0);
  });

  // Why: the promise is that the server learns the cell and no more. With
  // over 400 positions there are two batches; choosing the ids near the
  // user would show here.
  it('sends the same addresses from two corners of a cell, once each', async () => {
    const many = Array.from({ length: 450 }, (_, n) => ({
      ...POSITIONS[0]!,
      id: oid('P', n),
      partOf: oid('G', n),
      east: BOX.minE + 10 + (n % 280),
      north: BOX.minN + 10 + (n % 270),
    }));
    const runs: string[][] = [];
    for (const corner of [inCell(1, 1), inCell(199, 199)]) {
      store = createSurveyPointTestStore();
      startTestRecording(store);
      const wfs = fakeWfs(many, POINTS);
      wire(wfs.fetchImpl);
      recordFix(store, corner);
      await settle();
      recordFix(store, inCell(100, 100));
      await settle();
      dispose();
      runs.push(wfs.urls);
    }
    expect(runs[0]).toHaveLength(3);
    expect(runs[1]).toEqual(runs[0]);
  });

  // Why: a fix that jitters at the border must not ask again; a user who
  // walked on needs the next box.
  it('asks again only after the user walked out of the cell', async () => {
    const wfs = fakeWfs([], []);
    wire(wfs.fetchImpl);
    recordFix(store, inCell(190, 100));
    await settle();
    // Time alone is no reason to ask again for a cell that loaded.
    await pass(120_000);
    recordFix(store, inCell(224, 100));
    await settle();
    expect(wfs.urls).toHaveLength(1);
    recordFix(store, inCell(226, 100));
    await settle();
    expect(wfs.urls).toHaveLength(2);
    expect(wfs.urls[1]).toContain(`BBOX=${BOX.minE + 200},${BOX.minN},`);
  });
});

describe('when a load fails', () => {
  const firstPoints = async (): Promise<void> => {
    recordFix(store, inCell(10, 10));
    await settle();
    expect(slice().points).toHaveLength(2);
  };
  /** Answers the first cell, then `next` for every later request. */
  const thenFetch = (next: typeof fetch): typeof fetch => {
    const good = fakeWfs(POSITIONS, POINTS).fetchImpl;
    let calls = 0;
    return (...args) => (++calls <= 2 ? good(...args) : next(...args));
  };
  const NEXT_CELL = inCell(300, 100);

  // Why: a phone in a dead zone can wait forever at each of these stages;
  // the limit is one for all of them, and the old points must stay.
  it.each<[string, () => typeof fetch, number]>([
    ['no answer at all', () => hangingFetch().fetchImpl, 0],
    [
      'headers and a hanging body',
      () => () =>
        Promise.resolve(
          new Response(new ReadableStream<Uint8Array>({ pull: () => {} }), {
            headers: { 'content-type': 'text/xml' },
          })
        ),
      0,
    ],
    [
      'a first request that uses most of the time',
      () => (input) =>
        isPositionRequest(input as string)
          ? new Promise((resolve) => {
              setTimeout(
                () =>
                  resolve(
                    xmlResponse(
                      positionsXml(
                        POSITIONS.map((p) => ({ ...p, east: p.east + 200 }))
                      )
                    )
                  ),
                25_000
              );
            })
          : new Promise(() => {}),
      25_000,
    ],
  ])('ends as failed after 30 s with %s', async (_what, next, firstTakes) => {
    wire(thenFetch(next()));
    await firstPoints();
    recordFix(store, NEXT_CELL);
    await settle();
    await pass(firstTakes);
    await pass(29_900 - firstTakes);
    expect(slice().phase).toBe('loading');
    await pass(200);
    expect(slice().phase).toBe('failed');
    expect(slice().points).toHaveLength(2);
  });

  // Why: a broken answer is an outage for the user, not "no marks here".
  it('ends as failed and keeps the points after a broken answer', async () => {
    wire(thenFetch(() => Promise.resolve(xmlResponse('<html/>'))));
    await firstPoints();
    recordFix(store, NEXT_CELL);
    await settle();
    expect(slice().phase).toBe('failed');
    expect(slice().points).toHaveLength(2);
  });

  // Why: a gap in the mobile network heals, but a dead service must not be
  // asked at every fix.
  it('tries a cell three times, 60 s apart, then no more', async () => {
    const fetchImpl = vi.fn(() => Promise.reject(new TypeError('offline')));
    wire(fetchImpl);
    const fixAfter = async (ms: number): Promise<number> => {
      await pass(ms);
      recordFix(store, inCell(10, 10));
      await settle();
      return fetchImpl.mock.calls.length;
    };
    expect(await fixAfter(0)).toBe(1);
    expect(await fixAfter(59_000)).toBe(1);
    expect(await fixAfter(1_000)).toBe(2);
    expect(await fixAfter(60_000)).toBe(3);
    expect(await fixAfter(600_000)).toBe(3);
  });
});

describe('what ends a request', () => {
  // Why: the late answer belongs to a place the user left.
  it('a new cell aborts the old request and drops its late answer', async () => {
    const answers: ((r: Response) => void)[] = [];
    const signals: AbortSignal[] = [];
    wire(((_url: unknown, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise<Response>((resolve) => answers.push(resolve));
    }) as typeof fetch);
    recordFix(store, inCell(10, 10));
    recordFix(store, inCell(300, 10));
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    answers[0]!(xmlResponse(positionsXml(POSITIONS)));
    await settle();
    expect(slice()).toMatchObject({ phase: 'loading', points: [] });
    expect(slice().cell).not.toBe(CELL);
    expect(answers).toHaveLength(2);
  });

  // Why: after Stop nobody looks at the points, and a request must not go
  // on in the background.
  it.each<[string, () => void]>([
    ['the end of the recording', () => store.dispatch(endSession())],
    ['a detach', () => dispose()],
    [
      'the reset for a new recording',
      () => store.dispatch(resetSlamAppState()),
    ],
    [
      'a fix in an area without a source',
      () => recordFix(store, { lat: 48, lon: 8 }),
    ],
  ])('%s aborts it', async (_what, end) => {
    const { fetchImpl, signals } = hangingFetch();
    wire(fetchImpl);
    recordFix(store, inCell(10, 10));
    expect(slice().phase).toBe('loading');
    end();
    expect(signals[0]!.aborted).toBe(true);
    await settle();
    expect(slice().phase).not.toBe('loading');
    expect(slice().phase).not.toBe('failed');
    expect(slice().cell).toBeNull();
  });

  // Why: the slice is emptied between recordings, so a loader that thought
  // the cell done, or its attempts used up, would leave the second
  // recording without points.
  it.each<[string, number, boolean]>([
    ['a load', 1, true],
    ['three failures', 3, false],
    ['an abort', 1, false],
  ])(
    'a second recording in the same cell loads after %s',
    async (what, tries, ok) => {
      const wfs = fakeWfs(POSITIONS, POINTS);
      let calls = 0;
      let broken = !ok;
      wire((...args) => {
        calls += 1;
        if (!broken) return wfs.fetchImpl(...args);
        return what === 'an abort'
          ? new Promise(() => {})
          : Promise.reject(new TypeError('offline'));
      });
      for (let i = 0; i < tries; i++) {
        recordFix(store, inCell(10, 10));
        await pass(what === 'an abort' ? 0 : 60_000);
      }
      store.dispatch(endSession());
      store.dispatch(resetSlamAppState());
      startTestRecording(store);
      expect(slice()).toMatchObject({ phase: 'idle', points: [], attempts: 0 });
      broken = false;
      const before = calls;
      recordFix(store, inCell(10, 10));
      await settle();
      expect(calls).toBeGreaterThan(before);
      expect(slice()).toMatchObject({ phase: 'ready', attempts: 1 });
    }
  );
});

describe('what it leaves alone', () => {
  // Why: the log is written into the recording that users share, and goes
  // into error reports. A browser or a proxy may put the address into its
  // error message, and the number of points can tell which box it was.
  it('logs no address, cell, position or number of points', async () => {
    let fail = false;
    const wfs = fakeWfs(POSITIONS, [
      POINTS[0]!,
      { id: oid('G', 2), mark: 9500 },
    ]);
    wire((input, init) =>
      fail
        ? Promise.reject(new Error(`cannot reach ${input as string}`))
        : wfs.fetchImpl(input, init)
    );
    recordFix(store, inCell(10, 10));
    await settle();
    fail = true;
    recordFix(store, inCell(300, 10));
    await settle();
    const lines = getLogBuffer()
      .filter((entry) => entry.tag === 'SurveyPoints')
      .map((entry) => entry.message);
    expect(lines).toEqual([
      'Loaded, 0 unusable features dropped',
      'Load failed: Error',
    ]);
  });

  // Why: survey points are no reference points and must never enter the
  // alignment.
  it('dispatches only its own actions and leaves the other slices as they are', async () => {
    const wfs = fakeWfs(POSITIONS, POINTS);
    wire(wfs.fetchImpl);
    recordFix(store, inCell(10, 10));
    const { gpsData, refPoints } = store.getState();
    await settle();
    expect(slice().phase).toBe('ready');
    expect(store.getState().gpsData).toBe(gpsData);
    expect(store.getState().refPoints).toBe(refPoints);
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.every((type) => type.startsWith('surveyPoints/'))).toBe(
      true
    );
  });

  // Why: the listener runs inside the dispatch that records a fix; its
  // throw would lose the caller's next step.
  it('never throws into the dispatch that records a fix', () => {
    wire(hangingFetch().fetchImpl, [
      {
        ...createNwSurveyPointSource(),
        get bounds(): never {
          throw new Error('broken source');
        },
      },
    ]);
    expect(() => recordFix(store, inCell(10, 10))).not.toThrow();
  });

  // Why: another part of the app that throws at the loader's action must not
  // become an unhandled rejection, nor leave the cell loading for ever.
  it.each(['surveyPoints/loadStarted', 'surveyPoints/loadSucceeded'])(
    'survives a subscriber that throws at %s',
    async (type) => {
      const rejections: unknown[] = [];
      const onRejection = (err: unknown): void => void rejections.push(err);
      process.on('unhandledRejection', onRejection);
      try {
        const wfs = fakeWfs(POSITIONS, POINTS);
        wire(wfs.fetchImpl, undefined, type);
        recordFix(store, inCell(10, 10));
        await settle();
        expect(actions).toContain(type);
        expect(rejections).toEqual([]);
        expect(slice().phase).not.toBe('loading');
      } finally {
        process.off('unhandledRejection', onRejection);
      }
    }
  );

  // Why: a source that throws before it returns a promise is a failure like
  // any other.
  it('treats a source that throws at once as a failed load', async () => {
    wire(hangingFetch().fetchImpl, [
      {
        ...createNwSurveyPointSource(),
        load: () => {
          throw new Error('broken source');
        },
      },
    ]);
    recordFix(store, inCell(10, 10));
    await settle();
    expect(slice().phase).toBe('failed');
  });

  // Why: boundary points of one box and the marks are joined by the source;
  // this pins that the two answers of the fixture really are two requests.
  it('sends both requests of a load', async () => {
    const seen: string[] = [];
    wire((input) => {
      const url = input as string;
      seen.push(isPositionRequest(url) ? 'positions' : 'points');
      return Promise.resolve(
        xmlResponse(
          isPositionRequest(url)
            ? positionsXml(POSITIONS)
            : boundaryPointsXml(POINTS)
        )
      );
    });
    recordFix(store, inCell(10, 10));
    await settle();
    expect(seen).toEqual(['positions', 'points']);
  });
});
