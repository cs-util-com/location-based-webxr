/**
 * Why these tests matter: the readers in `zip-reader.ts` open zips a user
 * picked or found on disk (the Recorder's replay picker accepts ANY zip),
 * so each must refuse a crafted archive with the caps of
 * `archive-limits.ts` rather than read it. Two crafted archives cover the
 * two kinds of read: an end record declaring a central directory past
 * `maxDirectoryBytes` (the listing, which zip.js reads in ONE piece), and
 * entries that inflate past a cap (the bytes actually produced). Each test
 * fails if its reader goes back to zip.js's own uncapped listing or
 * writers.
 */

import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';

import { directoryOnlyZip } from '../test-utils/zip-central-directory';
import { ArchiveLimitError, DEFAULT_ARCHIVE_LIMITS } from './archive-limits';
import { ZIP_APPEND_DIRECTORY_LIMITS } from './zip-append';
import {
  loadActionsFromZip,
  loadEntriesFromSubdir,
  loadGpsPathFromBlob,
  loadSessionMetadata,
  loadSessionMetadataFromBlob,
  readZipEntries,
  RECORDING_DIRECTORY_LIMITS,
  type ZipSource,
} from './zip-reader';

const MiB = 1024 * 1024;

/** All zeros except an end record that declares one entry and a central
 *  directory 1 MiB past the recording directory cap, at offset 0. Uncapped,
 *  zip.js reads that whole "directory" and then fails on its bytes. */
function zipWithOversizedDirectory(): Uint8Array<ArrayBuffer> {
  const directory = RECORDING_DIRECTORY_LIMITS.maxDirectoryBytes + MiB;
  const out = new Uint8Array(directory + 22);
  const view = new DataView(out.buffer, directory);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, 1, true); // entries on this disk
  view.setUint16(10, 1, true); // entries in total
  view.setUint32(12, directory, true); // directory size
  view.setUint32(16, 0, true); // directory offset
  return out;
}

async function deflatedZip(
  files: Record<string, string>
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { level: 9 });
  for (const [name, text] of Object.entries(files)) {
    await writer.add(name, new TextReader(text));
  }
  return new Uint8Array(await writer.close());
}

async function rejectionOf(work: Promise<unknown>): Promise<ArchiveLimitError> {
  const err = await work.then(
    () => null,
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(ArchiveLimitError);
  return err as ArchiveLimitError;
}

describe('zip-reader readers refuse an archive past the directory cap', () => {
  it('readZipEntries', async () => {
    const err = await rejectionOf(readZipEntries(zipWithOversizedDirectory()));
    expect(err.kind).toBe('directory-bytes');
  });

  it('loadActionsFromZip', async () => {
    const err = await rejectionOf(
      loadActionsFromZip(zipWithOversizedDirectory())
    );
    expect(err.kind).toBe('directory-bytes');
  });

  it('loadSessionMetadata', async () => {
    const err = await rejectionOf(
      loadSessionMetadata(zipWithOversizedDirectory())
    );
    expect(err.kind).toBe('directory-bytes');
  });

  it('loadSessionMetadataFromBlob', async () => {
    const err = await rejectionOf(
      loadSessionMetadataFromBlob(new Blob([zipWithOversizedDirectory()]))
    );
    expect(err.kind).toBe('directory-bytes');
  });
});

describe('zip-reader readers refuse entries that inflate past a cap', () => {
  it('loadEntriesFromSubdir: getText stops at maxTextEntryBytes', async () => {
    // A valid JSON object padded past the text cap: zip.js would inflate
    // it whole onto the heap, and JSON.parse would accept it.
    const padded =
      '{"id":"a"}' + ' '.repeat(DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes);
    const zip = await deflatedZip({ 'refPoints/a.json': padded });
    const [entry] = await loadEntriesFromSubdir(zip, 'refPoints');
    const err = await rejectionOf(entry!.getText());
    expect(err.kind).toBe('entry-bytes');
    expect(err.limit).toBe(DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes);
  });

  it('loadGpsPathFromBlob: actions past the archive total give no path', async () => {
    // Each action is a real GPS fix padded to just under the per-file cap
    // it is skipped at (its declared size is honest), so only the archive
    // total can stop them: 70 of them inflate to 70 MB, past the 64 MiB
    // floor a zip this small is allowed. Uncapped, the reader returns all
    // 70 points.
    const fix = JSON.stringify({
      type: 'gpsData/recordGpsEvent',
      payload: {
        rawGpsPoint: { id: 'g', latitude: 50, longitude: 8, timestamp: 1 },
      },
    });
    const padded = fix + ' '.repeat(1_000_000 - fix.length);
    const files: Record<string, string> = {};
    for (let i = 1; i <= 70; i += 1) {
      files[`actions/${String(i).padStart(6, '0')}.json`] = padded;
    }
    const zip = await deflatedZip(files);
    expect(zip.length * DEFAULT_ARCHIVE_LIMITS.totalRatio).toBeLessThan(
      DEFAULT_ARCHIVE_LIMITS.totalFloorBytes
    );
    expect(await loadGpsPathFromBlob(new Blob([zip]))).toEqual([]);
  });
});

describe('withCappedZipEntries over a zip.js Reader', () => {
  it('refuses a Reader whose size is unusable after init, before reading', async () => {
    // A Reader handed in untyped (a consumer of the published dist) may
    // report no size; every clamp of the capped reader would then be NaN.
    let reads = 0;
    const reader = {
      size: undefined,
      init: () => Promise.resolve(),
      readUint8Array: () => {
        reads += 1;
        return Promise.resolve(new Uint8Array(0));
      },
    } as unknown as ZipSource;
    await expect(readZipEntries(reader)).rejects.toThrow(/unusable size/);
    expect(reads).toBe(0);
  });
});

describe('a recording zip is listed under the recording directory caps', () => {
  // An hour of recording at the shipped defaults writes about 20 000
  // entries (one per action, one per image), so the recording readers list
  // under the same caps as the in-place append (`ZIP_APPEND_DIRECTORY_LIMITS`),
  // not the downloaded-tour default. Each fails if its reader goes back to
  // `DEFAULT_ARCHIVE_LIMITS.maxEntries`.
  const names = Array.from(
    { length: DEFAULT_ARCHIVE_LIMITS.maxEntries + 1 },
    (_, i) => `actions/${String(i + 1).padStart(6, '0')}.json`
  );

  it('readZipEntries lists past the downloaded-tour entry cap', async () => {
    const entries = await readZipEntries(directoryOnlyZip(names));
    expect(entries).toHaveLength(names.length);
  });

  it('loadSessionMetadataFromBlob reads such a recording as one without session.json', async () => {
    const zip = directoryOnlyZip(names);
    expect(await loadSessionMetadataFromBlob(new Blob([zip]))).toBeNull();
  });

  it('still refuses a directory past the recording entry cap', async () => {
    const many = Array.from(
      { length: ZIP_APPEND_DIRECTORY_LIMITS.maxEntries + 1 },
      (_, i) => `a/${i}`
    );
    const err = await rejectionOf(readZipEntries(directoryOnlyZip(many)));
    expect(err.kind).toBe('entry-count');
  });
});
