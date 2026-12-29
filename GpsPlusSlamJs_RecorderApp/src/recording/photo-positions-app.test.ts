import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { inChosenFile, walkZip } from '../test-utils/walk-zip';
import {
  endPositionsWithPage,
  photoPositionsStarter,
} from './photo-positions-app';
import { startPhotoPositionsJob } from './photo-positions-job';

/**
 * Why these tests matter: the calculation has not been tried on a phone, and
 * it writes into the zip of a recording. An ordinary visit must not get it.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('photoPositionsStarter', () => {
  it.each([
    '',
    '?debug=1',
    '?positions',
    '?positions=1',
    '?positions=Exact',
    '?position=exact',
  ])('gives none for "%s"', (search) => {
    expect(photoPositionsStarter(search)).toBeUndefined();
  });

  // Why: a worker started from a blob: takes the page's policy along, which
  // may switch WebAssembly off in it; nothing reports that.
  it('starts a module worker from an address of its own', async () => {
    const made: [string, WorkerOptions | undefined][] = [];
    vi.stubGlobal(
      'Worker',
      class {
        constructor(url: URL, options?: WorkerOptions) {
          // The zip library asks for workers of its own.
          if (/photo-poses/.test(String(url)))
            made.push([String(url), options]);
          throw new Error('no workers here');
        }
      }
    );
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    // The photos of the walk are no pictures; these bytes begin as one of
    // 64 x 48.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 48, 0, 64, 1, 1, 0x11, 0,
    ]);
    const { zip } = await inChosenFile(
      new MockOPFSDirectoryHandle('downloads'),
      await walkZip({ picture: jpeg })
    );
    const release = vi.fn(() => Promise.resolve());
    const start = photoPositionsStarter('?debug=1&positions=exact');
    await start?.({
      sessionName: 'walk',
      zip,
      dispatch: () => {},
      onAdded: () => {},
      release,
      keepZipOnly: () => Promise.resolve(),
    }).settled;
    expect(made).toHaveLength(1);
    expect(made[0]?.[0]).not.toMatch(/^blob:/);
    expect(made[0]?.[1]).toEqual({ type: 'module' });
    expect(release).toHaveBeenCalledExactlyOnceWith(zip.size);
  });
});

// Why: a page that goes must not begin a write into the only finished zip, and
// the browser copy waits for the end of the calculation.
describe('endPositionsWithPage', () => {
  it('ends the job without a write when the page goes, not when it is kept', async () => {
    const chosen = await inChosenFile(
      new MockOPFSDirectoryHandle('downloads'),
      await walkZip()
    );
    const writes = vi.spyOn(chosen.zip.handle, 'createWritable');
    const terminate = vi.fn();
    let asked = 0;
    const job = startPhotoPositionsJob(
      {
        sessionName: 'walk',
        zip: chosen.zip,
        dispatch: () => {},
        onAdded: () => {},
        release: () => Promise.resolve(),
        keepZipOnly: () => Promise.resolve(),
      },
      {
        calculation: {
          // One that never answers.
          spawn: () => ({
            onmessage: null,
            onmessageerror: null,
            onerror: null,
            postMessage: () => {
              asked += 1;
            },
            terminate,
          }),
          photoSize: () => Promise.resolve({ width: 64, height: 48 }),
        },
        libraryVersion: () => '1',
        estimate: () => Promise.resolve({ quota: 1e9, usage: 0 }),
        keepAwake: () => ({ end: () => {} }),
        warnOnLeave: () => {},
      }
    );
    const page = new EventTarget();
    const goes = (persisted: boolean) =>
      page.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }));
    endPositionsWithPage(page, () => {
      job.end();
      return job.settled;
    });
    await vi.waitFor(() => expect(asked).toBe(1));
    goes(true);
    expect(terminate).not.toHaveBeenCalled();
    goes(false);
    expect(terminate).toHaveBeenCalled();
    await job.settled;
    expect(writes).not.toHaveBeenCalled();
  });
});
