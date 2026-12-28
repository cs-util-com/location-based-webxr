import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { describe, expect, it, vi } from 'vitest';

import { countFolderFiles, openZipOnlyFile } from './session-folders';
import { keepZipOnlyEntries, keptZipOnlyEntries } from './zip-only-entries';

/**
 * Why these tests matter: when a page dies in the second write, the zip can be
 * broken and the page's memory is gone. What is kept here is then the only
 * copy of the places of the printed codes and of the log.
 */

const REF = { scenarioName: 'park', sessionName: 'recording-a' };
const ONLY = {
  'qr/code-1.json': '{"lat":1}',
  'qr/deeper/code-2.json': '{"lat":2}',
  'sparse/0/points3D.txt': 'points',
  'diagnostics/logs.txt': 'line',
};
const ALSO_IN_THE_BROWSER = {
  'session.json': '{}',
  'actions/000001.json': '{}',
  'images/qr/1.jpg': 'photo',
  'refPoints/p.json': '{}',
};

async function zipOf(entries: Record<string, string>): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  for (const [path, text] of Object.entries(entries)) {
    await writer.add(path, new TextReader(text));
  }
  return writer.close();
}

async function storage() {
  const appDir = new MockOPFSDirectoryHandle('gps-plus-slam');
  const make = { create: true };
  const scenarios = await appDir.getDirectoryHandle('scenarios', make);
  const scenario = await scenarios.getDirectoryHandle('park', make);
  const session = await scenario.getDirectoryHandle('recording-a', make);
  const names = async () => {
    const out: string[] = [];
    for await (const name of scenario.keys()) out.push(name);
    return out.sort();
  };
  return { appDir, scenario, session, names };
}

/** Everything kept, by its path in a zip. */
async function kept(appDir: FileSystemDirectoryHandle) {
  const out: Record<string, string> = {};
  for (const part of await keptZipOnlyEntries(appDir, REF)) {
    const count = await part.contribute(async (path, blob) => {
      out[`${part.subdir}/${path}`] = await blob.text();
    });
    expect(count).toBeGreaterThan(0);
  }
  return out;
}

describe('what only the zip has', () => {
  it('is kept whole, beside the folder of the recording', async () => {
    const t = await storage();
    await keepZipOnlyEntries(
      t.appDir,
      REF,
      await zipOf({ ...ALSO_IN_THE_BROWSER, ...ONLY })
    );
    expect(await kept(t.appDir)).toEqual(ONLY);
    // A file more in the folder would refuse the release of the recording.
    expect(await countFolderFiles(t.session)).toBe(0);
    expect(await t.names()).toEqual(['recording-a', 'recording-a.zip-only']);
  });

  it('is nothing for a zip without any of it', async () => {
    const t = await storage();
    await keepZipOnlyEntries(t.appDir, REF, await zipOf(ALSO_IN_THE_BROWSER));
    expect(await kept(t.appDir)).toEqual({});
    expect(await t.names()).toEqual(['recording-a']);
  });

  // Why: the zip is written to next. Going on without them is the loss this
  // module is there to prevent.
  it.each<[string, (file: FileSystemFileHandle) => void]>([
    [
      'the browser has no room',
      (file) => {
        vi.spyOn(file, 'createWritable').mockRejectedValue(new Error('full'));
      },
    ],
    [
      'the browser gives back something else',
      (file) => {
        vi.spyOn(file, 'getFile').mockResolvedValue(new File(['x'], 'x'));
      },
    ],
  ])('rejects and leaves nothing when %s', async (_what, breakIt) => {
    const t = await storage();
    const real = t.scenario.getFileHandle.bind(t.scenario);
    vi.spyOn(t.scenario, 'getFileHandle').mockImplementation(
      async (name, options) => {
        const file = await real(name, options);
        breakIt(file);
        return file;
      }
    );
    await expect(
      keepZipOnlyEntries(t.appDir, REF, await zipOf(ONLY))
    ).rejects.toThrow();
    expect(await t.names()).toEqual(['recording-a']);
  });

  // Why: only the delete of the folder removes the file beside it.
  it('is not kept for a recording whose folder is gone', async () => {
    const t = await storage();
    await t.scenario.removeEntry('recording-a');
    await expect(
      keepZipOnlyEntries(t.appDir, REF, await zipOf(ONLY))
    ).rejects.toThrow(/no folder/);
    expect(await t.names()).toEqual([]);
  });

  // Why: the recording itself must still be completed then.
  it('reads as nothing when the file is damaged', async () => {
    const t = await storage();
    await openZipOnlyFile(t.appDir, REF, { create: true });
    expect(await keptZipOnlyEntries(t.appDir, REF)).toEqual([]);
  });
});
