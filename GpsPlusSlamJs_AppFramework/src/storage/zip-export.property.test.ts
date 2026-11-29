/**
 * Why this test matters: the recorder renders "Packaging N / M files" from
 * these reports while the zip packs in the background. For ANY session tree
 * (flat, nested, empty sub-folders, files of any size), the reports must
 * count up by one per file, keep one exact total, end exactly at that total
 * and at the summed byte size, and leave the archive's entry set unchanged
 * - a progress hook that altered what is packaged would be a data bug
 * hiding behind a UI feature.
 */

import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BlobReader, ZipReader } from '@zip.js/zip.js';
import { installOPFSMocks } from '../test-utils/browser-mocks';
import { exportSessionHandleAsZip, type ZipExportProgress } from './zip-export';

/** One file: a folder path (0-2 segments), a name and a size. */
const fileSpec = fc.record({
  dir: fc.array(fc.constantFrom('actions', 'images', 'deep'), {
    maxLength: 2,
  }),
  name: fc.stringMatching(/^[a-z0-9]{1,6}\.(json|jpg)$/),
  size: fc.integer({ min: 0, max: 64 }),
});

async function entryNames(blob: Blob): Promise<string[]> {
  const reader = new ZipReader(new BlobReader(blob));
  const entries = await reader.getEntries();
  await reader.close();
  return entries.filter((e) => !e.directory).map((e) => e.filename);
}

describe('exportSessionHandleAsZip onProgress (properties)', () => {
  let cleanup: () => void;
  let run = 0;

  beforeEach(() => {
    cleanup = installOPFSMocks().cleanup;
  });

  afterEach(() => {
    cleanup();
  });

  it('counts up by one per file to an exact total and byte sum, without changing the archive', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fileSpec, {
          maxLength: 12,
          // A file and a folder may not share a path either.
          selector: (f) => [...f.dir, f.name].join('/'),
        }),
        async (files) => {
          run += 1;
          const root = await navigator.storage.getDirectory();
          const session = await root.getDirectoryHandle(`s${run}`, {
            create: true,
          });
          for (const file of files) {
            let dir = session;
            for (const segment of file.dir) {
              dir = await dir.getDirectoryHandle(segment, { create: true });
            }
            const handle = await dir.getFileHandle(file.name, {
              create: true,
            });
            const writable = await handle.createWritable();
            await writable.write(new Blob([new Uint8Array(file.size)]));
            await writable.close();
          }

          const reports: ZipExportProgress[] = [];
          const withProgress = await exportSessionHandleAsZip(session, {
            onProgress: (p) => reports.push({ ...p }),
          });
          const without = await exportSessionHandleAsZip(session);

          expect(reports.map((r) => r.filesDone)).toEqual(
            files.map((_, i) => i + 1)
          );
          for (const r of reports) {
            expect(r.filesTotal).toBe(files.length);
          }
          for (let i = 1; i < reports.length; i++) {
            expect(reports[i].bytesDone).toBeGreaterThanOrEqual(
              reports[i - 1].bytesDone
            );
          }
          const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
          expect(reports.at(-1)?.bytesDone ?? 0).toBe(totalBytes);
          expect(withProgress.fileCount).toBe(files.length);
          expect((await entryNames(withProgress.blob)).sort()).toEqual(
            (await entryNames(without.blob)).sort()
          );
        }
      ),
      { numRuns: 40 }
    );
  });
});
