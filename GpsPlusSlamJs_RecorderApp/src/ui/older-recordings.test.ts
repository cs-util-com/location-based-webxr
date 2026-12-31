import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import { folderReading, selectStartScreen } from '../state/start-screen-slice';
import { createOlderRecordings } from './older-recordings';

const { stream, coverage, scenarios, zips, backfill, loadWay } = vi.hoisted(
  () => ({
    stream: vi.fn(),
    coverage: vi.fn(),
    scenarios: vi.fn(),
    zips: vi.fn(),
    backfill: vi.fn(),
    loadWay: vi.fn(),
  })
);
vi.mock('./recording-index', () => ({
  streamRecordingIndex: stream,
  loadCoverageCellsForEntry: coverage,
}));
vi.mock('../storage/recording-discovery', () => ({
  listScenariosFromFolder: scenarios,
  listSessionZipsInScenario: zips,
}));
vi.mock('../storage/coverage-backfill', () => ({
  backfillCoverageIntoZips: backfill,
}));
vi.mock('gps-plus-slam-app-framework/storage/zip-reader', () => ({
  loadGpsPathFromBlob: loadWay,
}));

const file = (name: string) => ({
  filename: name,
  date: new Date(5000),
  fileHandle: { getFile: vi.fn(() => Promise.resolve(name)) },
});
const found = (name: string, backfilled = false) => ({
  entry: file(name),
  scenario: 'mill',
  cells: ['8b1fb46622dafff'],
  backfilled,
});
const folder = (name = 'Walks') =>
  ({
    name,
    getDirectoryHandle: vi.fn((sub: string) => Promise.resolve({ sub })),
  }) as unknown as FileSystemDirectoryHandle;

interface Handlers {
  onTotal(total: number): void;
  onRecording(recording: ReturnType<typeof found>): void;
  signal: AbortSignal;
}
const streams = (...recordings: ReturnType<typeof found>[]) =>
  stream.mockImplementation((_folder: unknown, handlers: Handlers) => {
    handlers.onTotal(recordings.length);
    recordings.forEach((one) => handlers.onRecording(one));
    return Promise.resolve();
  });

let store: RecorderStore;
const older = () => selectStartScreen(store.getState()).older;
function setup() {
  store = createRecorderStore({ storageBackend: new NullStorageBackend() });
  store.dispatch(folderReading('Walks'));
  return createOlderRecordings(() => store);
}

beforeEach(() => {
  vi.resetAllMocks();
  scenarios.mockResolvedValue([]);
  zips.mockResolvedValue([]);
  coverage.mockResolvedValue({ cells: [], backfilled: false });
  streams();
});

describe('reading a folder', () => {
  // Why this test matters: people keep their zips loose or sorted into one
  // folder per scenario. Both must be listed, each with its own file.
  it('lists the loose zips and those in the subfolders', async () => {
    streams(found('a.zip'));
    scenarios.mockResolvedValue(['quay']);
    zips.mockResolvedValue([file('b.zip')]);
    const recordings = setup();
    await recordings.read(folder());

    expect(older()).toMatchObject({ total: 2, folder: { status: 'open' } });
    expect(older().recordings).toEqual([
      expect.objectContaining({ id: 0, filename: 'a.zip', scenario: 'mill' }),
      expect.objectContaining({ id: 1, filename: 'b.zip', scenario: 'quay' }),
    ]);
    expect(recordings.entryOf(1)?.filename).toBe('b.zip');
    expect(recordings.entryOf(2)).toBeNull();
  });

  it('leaves the folder failed when it cannot be read', async () => {
    stream.mockRejectedValue(new Error('gone'));
    await setup().read(folder());
    expect(older().folder).toMatchObject({
      status: 'failed',
      reason: 'Its recordings could not be read.',
    });
  });

  // Why this test matters: a slow first folder that kept writing would mix
  // two folders in one list, and its ids would point at the wrong files.
  it('drops the folder before when another one is picked', async () => {
    let endFirst!: () => void;
    let first!: Handlers;
    stream.mockImplementationOnce((_folder: unknown, handlers: Handlers) => {
      first = handlers;
      return new Promise<void>((resolve) => (endFirst = resolve));
    });
    const recordings = setup();
    const firstRead = recordings.read(folder('First'));
    await vi.waitFor(() => expect(first).toBeDefined());
    streams(found('second.zip'));
    await recordings.read(folder('Second'));
    expect(first.signal.aborted).toBe(true);
    // It is counted late: its number is not the second folder's.
    first.onTotal(900);
    endFirst();
    await firstRead;
    expect(older().total).toBe(1);
    expect(older().recordings.map((r) => r.filename)).toEqual(['second.zip']);
    expect(older().folder.status).toBe('open');
  });

  it('stops reading when it is told to', async () => {
    let handed!: Handlers;
    stream.mockImplementation((_folder: unknown, handlers: Handlers) => {
      handed = handlers;
      return Promise.resolve();
    });
    const recordings = setup();
    recordings.stop();
    await recordings.read(folder());
    recordings.stop();
    expect(handed.signal.aborted).toBe(true);
  });
});

describe('the way of a recording', () => {
  // Why this test matters: a zip can be large; looking at a recording twice
  // must not read it twice. A broken one is a recording without a way.
  it('is read once, and empty when the zip is broken', async () => {
    streams(found('a.zip'), found('b.zip'));
    const recordings = setup();
    await recordings.read(folder());
    loadWay.mockResolvedValueOnce([{ lat: 1, lng: 2 }]);
    expect(await recordings.wayOf(0)).toEqual([{ lat: 1, lng: 2 }]);
    expect(await recordings.wayOf(0)).toEqual([{ lat: 1, lng: 2 }]);
    expect(loadWay).toHaveBeenCalledTimes(1);
    loadWay.mockRejectedValueOnce(new Error('broken'));
    expect(await recordings.wayOf(1)).toEqual([]);
    expect(await recordings.wayOf(9)).toEqual([]);
  });
});

describe('writing map data', () => {
  // Why this test matters: the writer unzips and rewrites whole recordings.
  // Started just before AR opens, it must wait for the end of AR as well.
  it('hands the writer the pause', async () => {
    const recordings = await read();
    backfill.mockResolvedValue({ embedded: 1, failed: 0 });
    recordings.pause();
    await recordings.writeMapData();
    const { ready } = backfill.mock.calls[0]![2] as {
      ready: () => Promise<void>;
    };
    const goesOn = vi.fn();
    const held = ready().then(goesOn);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(goesOn).not.toHaveBeenCalled();
    recordings.resume();
    await held;
    expect(goesOn).toHaveBeenCalled();
  });

  const read = async () => {
    scenarios.mockResolvedValue(['quay']);
    zips.mockResolvedValue([file('in-subfolder.zip')]);
    coverage.mockResolvedValue({
      cells: ['8b1fb46622dafff'],
      backfilled: true,
    });
    streams(found('has.zip'), found('lacks.zip', true));
    const recordings = setup();
    await recordings.read(folder());
    return recordings;
  };

  // Why this test matters: it changes a person's zips. Only those that lack
  // the data may be touched; the writer addresses files of the opened folder
  // itself, so none in a subfolder.
  it('touches only the loose zips that lack it', async () => {
    const recordings = await read();
    expect(older().recordings.map((r) => r.lacksMapData)).toEqual([
      false,
      true,
      false,
    ]);
    backfill.mockResolvedValue({
      embedded: 1,
      failed: 0,
      permissionDenied: false,
    });
    await recordings.writeMapData();
    expect(backfill.mock.lastCall?.[1]).toEqual([
      expect.objectContaining({ filename: 'lacks.zip' }),
    ]);
    expect(older().mapData).toEqual({ kind: 'done', written: 1, failed: 0 });
  });

  it('says a refused right, and a failure', async () => {
    const recordings = await read();
    backfill.mockResolvedValueOnce({
      embedded: 0,
      failed: 0,
      permissionDenied: true,
    });
    await recordings.writeMapData();
    expect(older().mapData).toEqual({ kind: 'refused' });
    backfill.mockRejectedValueOnce(new Error('disk'));
    await recordings.writeMapData();
    expect(older().mapData).toEqual({ kind: 'done', written: 0, failed: 1 });
  });

  // Why this test matters: two writers on one zip can destroy it.
  it('runs once at a time', async () => {
    const recordings = await read();
    let end!: (result: object) => void;
    backfill.mockImplementation(
      () => new Promise((resolve) => (end = resolve))
    );
    const first = recordings.writeMapData();
    await recordings.writeMapData();
    expect(backfill).toHaveBeenCalledTimes(1);
    end({ embedded: 1, failed: 0, permissionDenied: false });
    await first;
  });
});
