/**
 * Property test for in-place ZIP appending (`zip-append.ts`):
 * across random old ZIP archives (stored and deflated entries, with and
 * without Zip64 records) and random sets of appended files, zip.js reads every
 * entry after append, all old local headers and compressed bytes remain
 * byte-identical, and every appended entry matches the input bytes.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  BlobReader,
  BlobWriter,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from '@zip.js/zip.js';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from '../test-utils/browser-mocks';
import {
  appendEntriesToZipFile,
  inspectZipDirectory,
  type ZipAppendEntry,
} from './zip-append';

interface EntrySpec {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly deflated: boolean;
}

const entryNameArb = fc
  .tuple(
    fc.constantFrom('actions', 'images', 'sparse/0', 'refPoints'),
    fc.stringMatching(/^[a-z0-9_-]{1,12}$/),
    fc.constantFrom('.json', '.jpg', '.txt')
  )
  .map(([dir, stem, ext]) => `${dir}/${stem}${ext}`);

const entrySpecArb: fc.Arbitrary<EntrySpec> = fc.record({
  name: entryNameArb,
  bytes: fc.uint8Array({ minLength: 0, maxLength: 512 }),
  deflated: fc.boolean(),
});

async function buildOldZip(
  entries: readonly EntrySpec[],
  zip64: boolean
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { zip64 });
  for (const entry of entries) {
    await writer.add(
      entry.name,
      new Blob([new Uint8Array(entry.bytes)]).stream(),
      { level: entry.deflated ? 6 : 0, zip64 }
    );
  }
  const blob = await writer.close();
  return new Uint8Array(await blob.arrayBuffer());
}

describe('zip-append property', () => {
  // Why this test matters: binary ZIP format manipulation must hold across
  // stored and deflated old entries, Zip64 and standard archives, and empty or
  // binary payloads; any off-by-one in headers, CRC-32, or central directory
  // offsets would corrupt user recordings on disk.
  it('preserves old local headers and compressed bytes byte-for-byte and produces a valid archive readable by zip.js', async () => {
    await expect(
      fc.assert(
        fc.asyncProperty(
          fc.uniqueArray(entrySpecArb, {
            minLength: 1,
            maxLength: 5,
            selector: (e) => e.name,
          }),
          fc.uniqueArray(entrySpecArb, {
            minLength: 0,
            maxLength: 5,
            selector: (e) => e.name,
          }),
          fc.boolean(),
          fc.boolean(),
          async (oldEntries, rawNewEntries, oldZip64, forceAppendZip64) => {
            const oldNames = new Set(oldEntries.map((e) => e.name));
            const newEntries = rawNewEntries.filter(
              (e) => !oldNames.has(e.name)
            );

            const oldBytes = await buildOldZip(oldEntries, oldZip64);
            const dir = await inspectZipDirectory(new Blob([oldBytes]));
            expect(dir.kind).toBe('ok');
            if (dir.kind !== 'ok') return;

            for (const entry of oldEntries) {
              expect(dir.entries.get(entry.name)).toBe(entry.bytes.byteLength);
            }

            const folder = new MockOPFSDirectoryHandle('prop');
            folder.setStoredContent('archive.zip', oldBytes.slice().buffer);
            const handle = new MockOPFSFileHandle(
              'archive.zip',
              folder,
              'archive.zip'
            );

            const toAppend: ZipAppendEntry[] = newEntries.map((e) => ({
              path: e.name,
              size: e.bytes.byteLength,
              read: () => Promise.resolve(new Blob([new Uint8Array(e.bytes)])),
            }));

            const result = await appendEntriesToZipFile(handle, dir, toAppend, {
              forceZip64: forceAppendZip64,
            });
            expect(result.kind).toBe('appended');
            if (result.kind !== 'appended') return;
            expect(result.appended).toBe(newEntries.length);
            expect(result.fileCount).toBe(
              oldEntries.length + newEntries.length
            );

            const updatedFile = await handle.getFile();
            expect(updatedFile.size).toBe(result.bytes);
            const updatedBytes = new Uint8Array(
              await updatedFile.arrayBuffer()
            );

            // Every old local header and compressed payload stays byte-identical.
            expect(updatedBytes.slice(0, dir.cdOffset)).toEqual(
              oldBytes.slice(0, dir.cdOffset)
            );

            // zip.js reads back every old and appended entry with exact bytes and valid CRC-32.
            const reader = new ZipReader(new BlobReader(updatedFile), {
              checkCrc32: true,
            });
            const readBack = new Map<string, Uint8Array>();
            for (const entry of await reader.getEntries()) {
              if (!entry.directory) {
                readBack.set(
                  entry.filename,
                  await entry.getData(new Uint8ArrayWriter())
                );
              }
            }
            await reader.close();

            expect(readBack.size).toBe(oldEntries.length + newEntries.length);
            for (const e of oldEntries) {
              expect(readBack.get(e.name)).toEqual(e.bytes);
            }
            for (const e of newEntries) {
              expect(readBack.get(e.name)).toEqual(e.bytes);
            }
          }
        ),
        { numRuns: 50, seed: 20261202 }
      )
    ).resolves.toBeUndefined();
  }, 60_000);
});
