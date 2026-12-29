import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { describe, expect, it, vi } from 'vitest';

import { rewrittenZipFault, type ZipToCompare } from './rewritten-zip';

/**
 * Why these tests matter: the browser copy of a walk is deleted on this word,
 * and the module reads stored files straight from the zip, past the library
 * that would notice a broken entry.
 */

const FILES = {
  'session.json': '{"tag":"park"}',
  'actions/000001.json': '{"type":"a"}',
  'images/1.jpg': 'photo one',
};
const KEPT = { 'qr/a.json': '{"lat":1}' };

async function zipOf(
  entries: Record<string, string>,
  level: number
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level });
  for (const [path, text] of Object.entries(entries)) {
    await writer.add(path, new TextReader(text));
  }
  return new Uint8Array(await (await writer.close()).arrayBuffer());
}

async function session() {
  const root = new MockOPFSDirectoryHandle('recording');
  for (const [path, text] of Object.entries(FILES)) {
    const [name = '', folder] = path.split('/').reverse();
    const at =
      folder === undefined
        ? root
        : ((await root.getDirectoryHandle(folder, {
            create: true,
          })) as MockOPFSDirectoryHandle);
    at.setStoredContent(name, text);
  }
  return root;
}

const kept = {
  kind: 'kept',
  parts: [
    {
      subdir: 'qr',
      contribute: async (
        add: (path: string, blob: Blob) => Promise<void>
      ): Promise<number> => {
        await add('a.json', new Blob([KEPT['qr/a.json']]));
        return 1;
      },
    },
  ],
} as const;

async function faultOf(
  bytes: Uint8Array<ArrayBuffer>,
  over: Partial<ZipToCompare> = {}
) {
  const zip = { file: () => Promise.resolve(new Blob([bytes])), ...over };
  return rewrittenZipFault(await session(), kept, zip, false);
}

describe('rewrittenZipFault', () => {
  it.each([
    ['stored', 0],
    ['packed', 6],
  ])('takes a whole zip whose files are %s, and more in it', async (_w, l) => {
    const zip = await zipOf({ ...FILES, ...KEPT, 'more/x.json': '{}' }, l);
    expect(await faultOf(zip)).toBeNull();
  });

  // Why: any byte can be the wrong one. What may differ without harm is only
  // what no reader of the recording goes by, such as the times of the files.
  it('finds another byte wherever a file, its name, its checksum or its place is', async () => {
    const zip = await zipOf({ ...FILES, ...KEPT }, 0);
    const text = new TextDecoder('latin1').decode(zip);
    const places = new Set<number>();
    const add = (from: number, length: number) => {
      for (let i = 0; i < length; i += 1) places.add(from + i);
    };
    for (const [path, content] of Object.entries({ ...FILES, ...KEPT })) {
      add(text.indexOf(content), content.length);
      const local = text.indexOf(path);
      add(local, path.length);
      add(local - 30, 4);
      const record = text.lastIndexOf(path) - 46;
      add(record, 4);
      // The checksum, both sizes, and the place of the entry.
      add(record + 16, 12);
      add(record + 42, 4);
      add(record + 46, path.length);
    }
    const missed: number[] = [];
    for (const at of places) {
      const wrong = zip.slice();
      wrong[at] = (wrong[at] ?? 0) ^ 1;
      if ((await faultOf(wrong)) === null) missed.push(at);
    }
    expect(places.size).toBeGreaterThan(200);
    expect(missed).toEqual([]);
  });

  it.each(Object.keys({ ...FILES, ...KEPT }))(
    'finds that %s is missing',
    async (path) => {
      const some = Object.fromEntries(
        Object.entries({ ...FILES, ...KEPT }).filter(([name]) => name !== path)
      );
      expect(await faultOf(await zipOf(some, 0))).toBe('zip-differs');
    }
  );

  // Why: a caller's time limit starts anew with each step. Without them a
  // large recording would be cut off as one that hangs.
  it('tells its start and each file', async () => {
    const onStep = vi.fn();
    await faultOf(await zipOf({ ...FILES, ...KEPT }, 0), { onStep });
    expect(onStep).toHaveBeenCalledTimes(1 + 4);
  });
});
