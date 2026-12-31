/**
 * Holding the reading of a folder while AR runs, on real zips with only the
 * file handles faked.
 *
 * Why this test matters: a zip without map data is unzipped and parsed whole.
 * Beside a recording that work takes time from the AR frame loop and the photo
 * capture. A plain stop would lose the rest of the folder and leave the start
 * screen at "reading" for good, so it has to go on by itself afterwards.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MockFSDirectoryHandle,
  MockFSFileHandle,
} from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { produceTestZip } from 'gps-plus-slam-app-framework/test-utils/zip-round-trip-helpers';
import { createRecorderStore } from '../state/recorder-store';
import { folderReading, selectStartScreen } from '../state/start-screen-slice';
import { createOlderRecordings } from './older-recordings';

const LOOSE = 6;
const SORTED = 2;
/** The most zips that may be open at once when the pause comes. */
const IN_FLIGHT = 4;

const realGetFile = MockFSFileHandle.prototype.getFile;

async function setup() {
  const { zipData } = await produceTestZip({ scenarioName: 'Mill' });
  const root = new MockFSDirectoryHandle('Walks');
  for (let i = 0; i < LOOSE; i++) {
    root.addFile(`Mill-${i}-2026-03-01_09-00-00utc.zip`, zipData);
  }
  const quay = new MockFSDirectoryHandle('Quay');
  for (let i = 0; i < SORTED; i++) {
    quay.addFile(`Quay-${i}-2026-03-02_09-00-00utc.zip`, zipData);
  }
  root.addDirectory('Quay', quay);

  const opened = vi.spyOn(MockFSFileHandle.prototype, 'getFile');
  const store = createRecorderStore({
    storageBackend: new NullStorageBackend(),
  });
  store.dispatch(folderReading('Walks'));
  return {
    root,
    opened,
    recordings: createOlderRecordings(() => store),
    older: () => selectStartScreen(store.getState()).older,
  };
}

/** Longer than reading the whole folder takes when nothing holds it. */
const wait = () => new Promise((resolve) => setTimeout(resolve, 300));

afterEach(() => vi.restoreAllMocks());

describe('a pause of the reading', () => {
  it('opens no zip while it lasts, and reads the whole folder after it', async () => {
    const { root, opened, recordings, older } = await setup();
    recordings.pause();
    recordings.pause();
    const read = recordings.read(root);
    await wait();
    expect(opened).not.toHaveBeenCalled();
    expect(older().folder.status).toBe('reading');

    recordings.resume();
    await read;
    expect(older().folder.status).toBe('open');
    expect(older().recordings).toHaveLength(LOOSE + SORTED);
  });

  // Each number is a zip after which AR is opened: while the folder is
  // counted, while the loose zips are parsed, and in the subfolder.
  it.each([1, LOOSE + 1, 2 * LOOSE + 1])(
    'holds a read that is at its zip number %i',
    async (at) => {
      const { root, opened, recordings, older } = await setup();
      opened.mockImplementation(function (this: MockFSFileHandle) {
        if (opened.mock.calls.length === at) recordings.pause();
        return realGetFile.call(this);
      });
      const read = recordings.read(root);
      await wait();
      expect(opened.mock.calls.length).toBeLessThan(at + IN_FLIGHT);
      expect(older().folder.status).toBe('reading');

      recordings.resume();
      await read;
      expect(older().folder.status).toBe('open');
      expect(older().recordings).toHaveLength(LOOSE + SORTED);
    }
  );

  // Why this test matters: when the browser takes the folder back during a
  // recording, the read is dropped while it is held. The next start screen
  // must not go on reading a folder that is no longer open.
  it('reads nothing after it when the read was dropped meanwhile', async () => {
    const { root, opened, recordings, older } = await setup();
    recordings.pause();
    const read = recordings.read(root);
    // Until the read stands at its first zip; dropped sooner, it never waits.
    await wait();
    recordings.stop();
    recordings.resume();
    await read;
    expect(opened).not.toHaveBeenCalled();
    expect(older().folder.status).toBe('reading');
  });
});
