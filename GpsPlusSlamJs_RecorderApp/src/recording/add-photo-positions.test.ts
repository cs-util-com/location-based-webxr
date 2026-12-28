import {
  BlobReader,
  BlobWriter,
  TextReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from '@zip.js/zip.js';
import { PHOTO_POSITIONS_ENTRY } from 'gps-plus-slam-app-framework/ar/photo-positions-file';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { describe, expect, it, vi } from 'vitest';

import {
  addPhotoPositions,
  comparedWhole,
  unchangedFile,
  type AddPositionsEnv,
  type WrittenZip,
} from './add-photo-positions';

/**
 * Why these tests matter: the zip is a recorded walk that nobody can record
 * again, and the browser copy goes when this module says the zip is whole. A
 * refusal that writes anyway, or a damaged zip called whole, loses the walk.
 */

const TEXT = '{"format":1,"pieces":[]}';
const WALK = {
  'session.json': '{"odomCoordVersion":5}',
  'actions/000001.json': '{"type":"a"}',
  'images/frame-000001.jpg': 'photo one '.repeat(50),
};
const ROOM = () => Promise.resolve({ quota: 1e9, usage: 0 });
const envOf = (
  estimate: AddPositionsEnv['estimate'] = ROOM
): AddPositionsEnv => ({ estimate, keepZipOnly: () => Promise.resolve() });

async function zipOf(entries: Record<string, string>): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  for (const [path, text] of Object.entries(entries)) {
    await writer.add(path, new TextReader(text));
  }
  return writer.close();
}

async function entriesOf(blob: Blob): Promise<Record<string, string>> {
  const reader = new ZipReader(new BlobReader(blob));
  const out: Record<string, string> = {};
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    out[entry.filename] = new TextDecoder().decode(
      await entry.getData(new Uint8ArrayWriter())
    );
  }
  await reader.close();
  return out;
}

/** A recording's zip as Stop left it in the chosen file. */
async function written(entries: Record<string, string> = WALK) {
  const blob = await zipOf(entries);
  const bytes = await blob.arrayBuffer();
  const folder = new MockOPFSDirectoryHandle('downloads');
  folder.setStoredContent('walk.zip', bytes.slice(0));
  const handle = await folder.getFileHandle('walk.zip');
  const file = await handle.getFile();
  const zip: WrittenZip = {
    handle,
    size: file.size,
    lastModified: file.lastModified,
    blob,
  };
  const realWritable = handle.createWritable.bind(handle);
  const createWritable = vi.spyOn(handle, 'createWritable');
  return {
    zip,
    createWritable,
    realWritable,
    put: (content: ArrayBuffer) => folder.setStoredContent('walk.zip', content),
    stored: () => new Uint8Array(folder.getStoredContent('walk.zip') ?? []),
    original: new Uint8Array(bytes),
  };
}

/** `bytes` in the chosen file, with the size and time Stop read back;
 *  `blob` is what Stop built, when it was not `t`'s zip. */
async function onDisk(
  t: Awaited<ReturnType<typeof written>>,
  bytes: Uint8Array<ArrayBuffer>,
  blob = t.zip.blob
) {
  t.put(bytes.buffer);
  const { lastModified } = await t.zip.handle.getFile();
  return { ...t, zip: { ...t.zip, lastModified, blob } };
}

/** What an attempt answers, and whether it touched the file. */
async function attempt(
  t: Awaited<ReturnType<typeof written>>,
  estimate?: AddPositionsEnv['estimate']
) {
  const before = t.stored();
  const outcome = await addPhotoPositions(t.zip, TEXT, envOf(estimate));
  return {
    outcome,
    wrote: t.createWritable.mock.calls.length > 0,
    sameFile: Buffer.compare(before, t.stored()) === 0,
  };
}

/** Nothing written, for a reason like `why`. */
const untouched = (kind: 'not-written' | 'doubtful', why: RegExp) => ({
  outcome: { kind, why: expect.stringMatching(why) as string },
  wrote: false,
  sameFile: true,
});

/** Changes what the next writable does. */
function onNextWritable(
  t: Awaited<ReturnType<typeof written>>,
  change: (writable: FileSystemWritableFileStream) => void
): void {
  t.createWritable.mockImplementationOnce(async () => {
    const writable = await t.realWritable({ keepExistingData: true });
    change(writable);
    return writable;
  });
}

/** Lets the next write succeed, then calls `then` on what it left. */
function afterNextWrite(
  t: Awaited<ReturnType<typeof written>>,
  then: () => void
): void {
  onNextWritable(t, (w) => {
    const real = vi.mocked(w).close.getMockImplementation();
    vi.spyOn(w, 'close').mockImplementation(async () => {
      await real?.call(w);
      then();
    });
  });
}

describe('addPhotoPositions', () => {
  it('adds one entry and leaves every byte of the recording as it was', async () => {
    const t = await written();
    const r = await addPhotoPositions(t.zip, TEXT, envOf());
    if (r.kind !== 'added') throw new Error(r.why);
    expect(r.fileCount).toBe(4);
    expect(r.file.size).toBe(t.stored().length);
    expect(await entriesOf(new Blob([t.stored()]))).toEqual({
      ...WALK,
      [PHOTO_POSITIONS_ENTRY]: TEXT,
    });
  });

  describe('writes nothing, and says the file is as it was', () => {
    // Why: a full disk in the middle of a write is what this must never meet.
    it('without room for a second copy of the zip', async () => {
      const t = await written();
      const need = t.zip.size + TEXT.length;
      const room = (free: number) => () =>
        Promise.resolve({ quota: free + 10, usage: 10 });
      expect(await attempt(t, room(need - 1))).toEqual(
        untouched('not-written', /room/)
      );
      expect(
        (await addPhotoPositions(t.zip, TEXT, envOf(room(need)))).kind
      ).toBe('added');
    });

    it('when the room is not known', async () => {
      expect(
        await attempt(await written(), () => Promise.resolve(undefined))
      ).toEqual(untouched('not-written', /room/));
      expect(await attempt(await written(), () => Promise.resolve({}))).toEqual(
        untouched('not-written', /room/)
      );
    });

    // Why: the append does not check it, and a zip with a name twice is read
    // differently by every program.
    it('when the zip has positions already', async () => {
      expect(
        await attempt(
          await written({ ...WALK, [PHOTO_POSITIONS_ENTRY]: 'older' })
        )
      ).toEqual(untouched('not-written', /already/));
    });

    // Why: such a zip would have to be built anew, which risks all of it for
    // something the splat page can calculate itself.
    it('when the zip that was written cannot be appended to', async () => {
      const t = await written();
      const end = t.original.slice();
      // Stop itself wrote a zip whose end the append does not take.
      end[end.length - 22] = 0;
      expect(await attempt(await onDisk(t, end, new Blob([end])))).toEqual(
        untouched('not-written', /End-of-central-directory/)
      );
    });

    // Why: a page that dies in the write can leave a broken zip, and the
    // browser copy alone cannot give back what only the zip had.
    it('when what only the zip has cannot be kept', async () => {
      const t = await written();
      const keepZipOnly = vi.fn(() => Promise.reject(new Error('full')));
      expect(
        await addPhotoPositions(t.zip, TEXT, { estimate: ROOM, keepZipOnly })
      ).toEqual({
        kind: 'not-written',
        why: expect.stringContaining('full') as string,
      });
      expect(keepZipOnly).toHaveBeenCalledExactlyOnceWith(t.zip.blob);
      expect(t.createWritable).not.toHaveBeenCalled();
      expect(t.stored()).toEqual(t.original);
    });

    // Why: one byte over the limit, and the splat page no longer opens the
    // recording it could open before.
    it('when the zip would grow past what the splat page opens', async () => {
      const t = await written();
      const size = DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes - TEXT.length + 1;
      const real = await t.zip.handle.getFile();
      const large = new Proxy(real, {
        get: (file, key) =>
          key === 'size' ? size : (Reflect.get(file, key, file) as unknown),
      });
      vi.spyOn(t.zip.handle, 'getFile').mockResolvedValue(large);
      expect(
        await attempt({ ...t, zip: { ...t.zip, size } }, () =>
          Promise.resolve({ quota: 1e12, usage: 0 })
        )
      ).toEqual(untouched('not-written', /too large/));
    });
  });

  describe('keeps the browser copy, and writes nothing', () => {
    // Why: the size and the time are right, but the zip no longer opens. The
    // browser copy is the walk then.
    it('when the zip has no end any more, though its size and time are right', async () => {
      const t = await written();
      const broken = t.original.slice();
      broken[broken.length - 22] = 0;
      expect(await attempt(await onDisk(t, broken))).toEqual(
        untouched('doubtful', /End-of-central-directory/)
      );
    });

    // Why: the comparison takes long, and a page can die in it. The sign that
    // this zip proves nothing by its names and sizes has to be there before,
    // and a storage too full to keep the rest must not end the comparison.
    it('and notes the doubt before it compares such a zip', async () => {
      const t = await written();
      const broken = t.original.slice();
      broken[broken.length - 22] = 0;
      const { zip } = await onDisk(t, broken);
      const read = vi.spyOn(zip.blob, 'slice');
      let readBefore = -1;
      const keepZipOnly = vi.fn(() => {
        readBefore = read.mock.calls.length;
        return Promise.reject(new Error('full'));
      });
      expect(
        await addPhotoPositions(zip, TEXT, { estimate: ROOM, keepZipOnly })
      ).toMatchObject({ kind: 'doubtful' });
      expect(keepZipOnly).toHaveBeenCalledExactlyOnceWith(zip.blob, {
        inDoubt: true,
      });
      expect(readBefore).toBe(0);
      expect(read).toHaveBeenCalled();
    });

    // Why: the write takes the list of files from the disk. A wrong byte in
    // it would go into the new list, and a check against the list on the disk
    // would find nothing.
    it.each([
      ['the time of a file', 12],
      ["a file's place", 42],
    ])('when %s in the list has another byte', async (_what, at) => {
      const t = await written();
      const changed = t.original.slice();
      const name = new TextDecoder('latin1')
        .decode(changed)
        .lastIndexOf('session.json');
      const byte = name - 46 + at;
      changed[byte] = (changed[byte] ?? 0) ^ 1;
      const r = await attempt(await onDisk(t, changed));
      expect(r).toMatchObject({
        outcome: { kind: 'doubtful' },
        wrote: false,
        sameFile: true,
      });
    });

    // Why: the proof that the file is whole was about another file then.
    it('when the file has another size', async () => {
      const t = await written();
      t.put(await (await zipOf({ other: 'zip' })).arrayBuffer());
      const { lastModified } = await t.zip.handle.getFile();
      expect(await attempt({ ...t, zip: { ...t.zip, lastModified } })).toEqual(
        untouched('doubtful', /not the one/)
      );
    });

    it('when the file was written again with the same size', async () => {
      const t = await written();
      t.put(t.original.slice().buffer);
      expect(await attempt(t)).toEqual(untouched('doubtful', /not the one/));
    });

    it('when the file is gone', async () => {
      const t = await written();
      vi.spyOn(t.zip.handle, 'getFile').mockRejectedValue(
        new DOMException('gone', 'NotFoundError')
      );
      expect(await attempt(t)).toEqual(untouched('doubtful', /not the one/));
    });
  });

  describe('a write that fails', () => {
    it.each(['write', 'seek', 'close'] as const)(
      'at %s leaves the old file, and says so after reading all of it',
      async (step) => {
        const t = await written();
        onNextWritable(t, (w) => {
          vi.spyOn(w, step).mockRejectedValue(new Error('disk full'));
        });
        expect(await addPhotoPositions(t.zip, TEXT, envOf())).toEqual({
          kind: 'not-written',
          why: expect.stringContaining('disk full') as string,
        });
        expect(t.stored()).toEqual(t.original);
      }
    );

    it('because the browser gives no writable leaves the old file', async () => {
      const t = await written();
      t.createWritable.mockRejectedValue(new Error('not allowed'));
      expect(await addPhotoPositions(t.zip, TEXT, envOf())).toMatchObject({
        kind: 'not-written',
        why: expect.stringContaining('not allowed') as string,
      });
      expect(t.stored()).toEqual(t.original);
    });

    // Why: the browser promises that a failed write leaves the old file. A
    // walk does not rest on a promise that can be checked.
    it('and leaves a changed file keeps the browser copy', async () => {
      const t = await written();
      onNextWritable(t, (w) => {
        vi.spyOn(w, 'close').mockImplementation(() => {
          t.put(t.original.slice(0, 200).buffer);
          return Promise.reject(new Error('disk full'));
        });
      });
      expect(await addPhotoPositions(t.zip, TEXT, envOf())).toEqual({
        kind: 'doubtful',
        why: 'disk full',
      });
    });

    // Why: only a byte differs, and every size and name still fits.
    it('and leaves a file with one other byte keeps the browser copy', async () => {
      const t = await written();
      const changed = t.original.slice();
      changed[300] = (changed[300] ?? 0) ^ 1;
      onNextWritable(t, (w) => {
        vi.spyOn(w, 'close').mockImplementation(() => {
          t.put(changed.buffer);
          return Promise.reject(new Error('odd'));
        });
      });
      expect((await addPhotoPositions(t.zip, TEXT, envOf())).kind).toBe(
        'doubtful'
      );
    });
  });

  describe('a write that reports success is read back whole', () => {
    async function damagedBy(damage: (bytes: Uint8Array) => Uint8Array) {
      const t = await written();
      afterNextWrite(t, () => {
        t.put(damage(t.stored().slice()).slice().buffer);
      });
      return addPhotoPositions(t.zip, TEXT, envOf());
    }
    const flip = (at: (bytes: Uint8Array) => number) => (bytes: Uint8Array) => {
      const i = at(bytes);
      bytes[i] = (bytes[i] ?? 0) ^ 1;
      return bytes;
    };
    /** Where `text` begins, counted from the end for the directory's copy. */
    const find = (bytes: Uint8Array, text: string, last = false) => {
      const s = new TextDecoder('latin1').decode(bytes);
      return last ? s.lastIndexOf(text) : s.indexOf(text);
    };

    it.each<[string, (bytes: Uint8Array) => Uint8Array, RegExp]>([
      ['the file is shorter', (b) => b.slice(0, -1), /size/],
      [
        'a photo has another byte',
        flip((b) => find(b, 'photo one')),
        /recording/,
      ],
      [
        "a photo's place in the list is another",
        flip((b) => find(b, 'images/', true) - 4),
        /list of files|reaches|place/,
      ],
      [
        'the positions have another byte',
        flip((b) => find(b, TEXT)),
        /positions|signature|CRC/i,
      ],
      ['the end is not a zip any more', flip((b) => b.length - 22), /End-of/],
    ])('when %s', async (_what, damage, why) => {
      expect(await damagedBy(damage)).toEqual({
        kind: 'doubtful',
        why: expect.stringMatching(why) as string,
      });
    });

    // Why: the list still reads as a list then, and every byte of the
    // recording before it is right, so only its own comparison finds it. A
    // wrong checksum in it makes a photo that programs refuse to unpack.
    it.each([
      ['the time of a file', 12],
      ['the checksum of a file', 16],
    ])('when %s in the list has another byte', async (_what, at) => {
      expect(
        await damagedBy(flip((b) => find(b, 'session.json', true) - 46 + at))
      ).toEqual({ kind: 'doubtful', why: 'its list of files changed' });
    });

    it('when the file cannot be read back', async () => {
      const t = await written();
      afterNextWrite(t, () => {
        vi.spyOn(t.zip.handle, 'getFile').mockRejectedValue(new Error('gone'));
      });
      expect(await addPhotoPositions(t.zip, TEXT, envOf())).toEqual({
        kind: 'doubtful',
        why: 'gone',
      });
    });
  });
});

describe('unchangedFile', () => {
  it('answers the file until someone writes it', async () => {
    const t = await written();
    expect((await unchangedFile(t.zip))?.size).toBe(t.zip.size);
    t.put(t.original.slice().buffer);
    expect(await unchangedFile(t.zip)).toBeNull();
  });
});

// Why: called when reading the file has already failed once. It must answer,
// and a file that cannot be read is never called whole.
describe('comparedWhole', () => {
  it('goes by every byte', async () => {
    const t = await written();
    expect(await comparedWhole(t.zip, 'odd')).toEqual({
      kind: 'not-written',
      why: 'odd',
    });
    const last = t.original.slice();
    last[last.length - 1] = 1;
    t.put(last.buffer);
    expect((await comparedWhole(t.zip, 'odd')).kind).toBe('doubtful');
    vi.spyOn(t.zip.handle, 'getFile').mockRejectedValue(new Error('gone'));
    expect(await comparedWhole(t.zip, 'odd')).toEqual({
      kind: 'doubtful',
      why: 'odd; gone',
    });
  });
});
