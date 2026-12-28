import { describe, expect, it } from 'vitest';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { checkZipFile } from './zip-check-verdict';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import { blockBytes, MB } from './zip-check-blocks';
import {
  appendBlocks,
  makeTestZip,
  readBytes,
  writeBytes,
} from '../test-utils/zip-check-test-file';

/**
 * The verdict is the whole point of the page: a false "Good" would let an app
 * write into a file it can destroy, so every kind of damage is tried.
 */
const added = {
  path: 'added/000001.bin',
  size: MB,
  crc: crc32(blockBytes(99)),
};

async function setUp() {
  const zip = await makeTestZip(new MockOPFSDirectoryHandle(''), 3);
  const check = () =>
    checkZipFile(zip.handle, { old: zip.old, oldBytes: zip.oldBytes, added });
  const damage = async (
    change: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>
  ) => writeBytes(zip.handle, change(await readBytes(zip.handle)));
  return { ...zip, check, damage };
}

describe('checkZipFile', () => {
  // Why this matters: the expected result of a write that was cut.
  it('says the old file is whole when nothing was added', async () => {
    const { check } = await setUp();
    expect(await check()).toEqual({ kind: 'old-whole' });
  });

  // Why this matters: a write cut just after the swap leaves the new file.
  it('says the new file is whole when the entry is there and right', async () => {
    const { check, handle } = await setUp();
    await appendBlocks(handle, [[added.path, 99]]);
    expect(await check()).toEqual({
      kind: 'new-whole',
      bytes: (await handle.getFile()).size,
    });
  });

  // Why this matters: the feared result, a copy that stopped half-way. The
  // empty file is the same at its very start.
  it.each([0, 1, 100, MB, 2 * MB + 50])(
    'calls a file cut off after %i bytes broken and names both sizes',
    async (length) => {
      const { check, damage } = await setUp();
      await damage((bytes) => bytes.slice(0, length));
      const verdict = await check();
      expect(verdict.kind).toBe('broken');
      expect(JSON.stringify(verdict)).toContain('it had 3.00 MB');
    }
  );

  // Why this matters: a new file cut in its tail has all old blocks but no
  // directory, so no reader can open it.
  it('calls a new file with a cut tail broken', async () => {
    const { check, damage, handle } = await setUp();
    await appendBlocks(handle, [[added.path, 99]]);
    await damage((bytes) => bytes.slice(0, -40));
    expect((await check()).kind).toBe('broken');
  });

  // Why this matters: one wrong byte leaves sizes and directory intact, so
  // only the checksums can find it; the block must be named.
  it('names the block with one changed byte', async () => {
    const { check, damage } = await setUp();
    await damage((bytes) => {
      bytes[MB + 5000]! ^= 1;
      return bytes;
    });
    const verdict = await check();
    expect(verdict).toMatchObject({ kind: 'broken' });
    expect(JSON.stringify(verdict)).toContain('blocks/000002.bin');
    expect(JSON.stringify(verdict)).not.toContain('blocks/000001.bin');
  });

  // Why this matters: the entry arrived, but not its bytes.
  it('calls a new entry with other bytes broken', async () => {
    const { check, handle } = await setUp();
    await appendBlocks(handle, [[added.path, 98]]);
    expect(await check()).toEqual({
      kind: 'broken',
      problems: ['added/000001.bin: wrong checksum'],
    });
  });

  // Why this matters: a readable zip that lost or gained a block is not the
  // old file, even when every block it still has is right.
  it('finds a missing block and one that does not belong', async () => {
    const { handle, old, oldBytes } = await makeTestZip(
      new MockOPFSDirectoryHandle(''),
      2
    );
    const missing = { ...old[0]!, path: 'blocks/000003.bin' };
    expect(
      await checkZipFile(handle, { old: [...old, missing], oldBytes, added })
    ).toMatchObject({
      kind: 'broken',
      problems: [
        'blocks/000003.bin: missing',
        'The zip lists 2 entries instead of 3.',
      ],
    });
    await appendBlocks(handle, [['other.bin', 5]]);
    expect((await checkZipFile(handle, { old, oldBytes, added })).kind).toBe(
      'broken'
    );
  });

  // Why this matters: an unchanged file has an unchanged size; another size
  // means something was written, even when every block still reads right.
  it('does not call a file of another size the old one', async () => {
    const { handle, old, oldBytes } = await makeTestZip(
      new MockOPFSDirectoryHandle(''),
      1
    );
    expect(
      (await checkZipFile(handle, { old, oldBytes: oldBytes + 1, added })).kind
    ).toBe('broken');
  });

  // Why this matters: a lost file is a different finding than a broken one.
  it('says gone when the file cannot be opened', async () => {
    const { old, oldBytes } = await makeTestZip(
      new MockOPFSDirectoryHandle(''),
      1
    );
    const verdict = await checkZipFile(
      {
        getFile: () =>
          Promise.reject(new DOMException('no such file', 'NotFoundError')),
      },
      { old, oldBytes, added }
    );
    expect(verdict).toEqual({
      kind: 'gone',
      reason: 'NotFoundError: no such file',
    });
  });

  // Why this matters: a refused permission says nothing about the file and
  // must not be written down as a lost one.
  it('passes on a refused permission', async () => {
    const refused = new DOMException('no', 'NotAllowedError');
    await expect(
      checkZipFile(
        { getFile: () => Promise.reject(refused) },
        { old: [], oldBytes: 22, added }
      )
    ).rejects.toBe(refused);
  });
});
