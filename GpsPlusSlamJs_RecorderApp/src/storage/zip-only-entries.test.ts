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
  const read = await keptZipOnlyEntries(appDir, REF);
  if (read.kind !== 'kept') return read.kind;
  for (const part of read.parts) {
    const count = await part.contribute(async (path, blob) => {
      out[`${part.subdir}/${path}`] = await blob.text();
    });
    expect(count).toBeGreaterThan(0);
  }
  return out;
}

/** Ways the storage can fail to keep a file. */
const BROKEN: [string, (file: FileSystemFileHandle) => void][] = [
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
  // Why: the names and the sizes are right, and a code's place is not.
  [
    'the browser gives back a file with one other byte',
    (file) => {
      const real = file.getFile.bind(file);
      vi.spyOn(file, 'getFile').mockImplementation(async () => {
        const text = new TextDecoder('latin1').decode(
          await (await real()).arrayBuffer()
        );
        const wrong = text.replace('{"lat":1}', '{"lat":9}');
        return new File([Uint8Array.from(wrong, (c) => c.charCodeAt(0))], 'x');
      });
    },
  ],
];

/** Makes `breakIt` spoil each file that `folder` opens, once. */
function breakFiles(
  folder: FileSystemDirectoryHandle,
  breakIt: (file: FileSystemFileHandle) => void
): void {
  const real = folder.getFileHandle.bind(folder);
  const broken = new Set<FileSystemFileHandle>();
  vi.spyOn(folder, 'getFileHandle').mockImplementation(
    async (name, options) => {
      const file = await real(name, options);
      if (!broken.has(file)) breakIt(file);
      broken.add(file);
      return file;
    }
  );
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

  // Why: the file itself tells a later release that the zip may have been
  // written to again, and that needs no log and no code in it.
  it('is an empty file for a zip without any of it, and none before', async () => {
    const t = await storage();
    expect(await kept(t.appDir)).toBe('none');
    await keepZipOnlyEntries(t.appDir, REF, await zipOf(ALSO_IN_THE_BROWSER));
    expect(await kept(t.appDir)).toEqual({});
    expect(await t.names()).toEqual(['recording-a', 'recording-a.zip-only']);
  });

  // Why: the zip is written to next. Going on without them is the loss this
  // module is there to prevent.
  it.each(BROKEN)(
    'rejects and leaves nothing when %s',
    async (_what, breakIt) => {
      const t = await storage();
      breakFiles(t.scenario, breakIt);
      await expect(
        keepZipOnlyEntries(t.appDir, REF, await zipOf(ONLY))
      ).rejects.toThrow();
      expect(await t.names()).toEqual(['recording-a']);
    }
  );

  // Why: only the delete of the folder removes the file beside it.
  it('is not kept for a recording whose folder is gone', async () => {
    const t = await storage();
    await t.scenario.removeEntry('recording-a');
    await expect(
      keepZipOnlyEntries(t.appDir, REF, await zipOf(ONLY))
    ).rejects.toThrow(/no folder/);
    expect(await t.names()).toEqual([]);
  });

  // Why: read as "none", a completed zip would lack them without a word, and
  // the release would then delete the file that may still give them back.
  it('is told from nothing when the file is damaged', async () => {
    const t = await storage();
    await openZipOnlyFile(t.appDir, REF, { create: true });
    expect(await kept(t.appDir)).toBe('unreadable');
  });

  // Why: only a file that is there can be unreadable. A storage that did not
  // answer may answer the next time.
  it('is not called unreadable when the look for the file fails', async () => {
    const t = await storage();
    vi.spyOn(t.scenario, 'getFileHandle').mockRejectedValueOnce(
      new DOMException('busy', 'InvalidStateError')
    );
    await expect(keptZipOnlyEntries(t.appDir, REF)).rejects.toThrow('busy');
    expect(await kept(t.appDir)).toBe('none');
  });

  // Why: the file is the sign that this zip proves nothing by names and sizes.
  // Without it the next start would delete the only whole copy.
  it.each(BROKEN)(
    'leaves a file that reads as damaged for a zip in doubt when %s',
    async (_what, breakIt) => {
      const t = await storage();
      breakFiles(t.scenario, breakIt);
      await expect(
        keepZipOnlyEntries(t.appDir, REF, await zipOf(ONLY), { inDoubt: true })
      ).rejects.toThrow();
      // The file itself, not what the broken storage says of it.
      vi.restoreAllMocks();
      expect(await kept(t.appDir)).toBe('unreadable');
    }
  );

  // Why: reading the zip's own files out of it takes time, and a page can die
  // in it.
  it('makes the file of a zip in doubt before it reads the zip', async () => {
    const t = await storage();
    await expect(
      keepZipOnlyEntries(t.appDir, REF, new Blob(['no zip']), { inDoubt: true })
    ).rejects.toThrow();
    expect(await kept(t.appDir)).toBe('unreadable');
  });

  it('is kept whole for a zip in doubt too', async () => {
    const t = await storage();
    await keepZipOnlyEntries(t.appDir, REF, await zipOf(ONLY), {
      inDoubt: true,
    });
    expect(await kept(t.appDir)).toEqual(ONLY);
  });
});
