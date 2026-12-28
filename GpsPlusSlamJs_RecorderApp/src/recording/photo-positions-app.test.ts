import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { inChosenFile, walkZip } from '../test-utils/walk-zip';
import { photoPositionsStarter } from './photo-positions-app';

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
