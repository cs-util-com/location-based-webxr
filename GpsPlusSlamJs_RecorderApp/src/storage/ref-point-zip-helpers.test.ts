/**
 * Why these tests matter: `extractRefPointEntriesFromZip` reads the
 * reference points of every zip in the user's recordings folder, which
 * need not be zips the app wrote. Its reads must go through the archive
 * caps of `archive-limits.ts`: a valid definition padded past the text cap
 * would otherwise be inflated whole onto the heap and accepted.
 */

import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { directoryOnlyZip } from 'gps-plus-slam-app-framework/test-utils/zip-central-directory';
import { describe, expect, it } from 'vitest';

import {
  extractRefPointEntriesFromZip,
  isRefPointDefinitionShape,
} from './ref-point-zip-helpers';

async function deflatedZip(files: Record<string, string>): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), {
    level: 9,
  });
  for (const [name, text] of Object.entries(files)) {
    await writer.add(name, new TextReader(text));
  }
  return writer.close();
}

const DEFINITION = JSON.stringify({
  id: 'a',
  name: 'A',
  createdAt: 1,
  observations: [],
});

describe('extractRefPointEntriesFromZip', () => {
  it('reads a well-formed definition', async () => {
    const zip = await deflatedZip({ 'refPoints/a.json': DEFINITION });
    const { items, errors } = await extractRefPointEntriesFromZip(
      zip,
      'x.zip',
      isRefPointDefinitionShape,
      (def) => def.id
    );
    expect(items).toEqual(['a']);
    expect(errors).toEqual([]);
  });

  it('refuses an entry that inflates past the text cap, as one entry error', async () => {
    const zip = await deflatedZip({
      'refPoints/a.json':
        DEFINITION + ' '.repeat(DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes),
    });
    const { items, errors } = await extractRefPointEntriesFromZip(
      zip,
      'x.zip',
      isRefPointDefinitionShape,
      (def) => def.id
    );
    expect(items).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^x\.zip\/refPoints\/a\.json: .*too large/);
  });
});

describe('extractRefPointEntriesFromZip past the archive total', () => {
  it('stops at the first total-bytes refusal instead of one error per entry', async () => {
    // Five definitions just under the text cap pass the 64 MiB floor on the
    // fifth, which is charged up to the last chunk that fit. The allowance
    // is never given back, so every later entry larger than that remainder
    // would inflate one more chunk and be refused the same way: a sixth
    // must not add a second error.
    const big = DEFINITION + ' '.repeat(15 * 1024 * 1024);
    const files: Record<string, string> = {};
    for (let i = 1; i <= 5; i += 1) files[`refPoints/big${i}.json`] = big;
    files['refPoints/big6.json'] = DEFINITION + ' '.repeat(1024 * 1024);
    const zip = await deflatedZip(files);
    const { errors } = await extractRefPointEntriesFromZip(
      zip,
      'x.zip',
      isRefPointDefinitionShape,
      (def) => def.id
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^x\.zip\/refPoints\/big5\.json: /);
  });
});

describe('extractRefPointEntriesFromZip on a long recording', () => {
  it('lists past the downloaded-tour entry cap, under the recording caps', async () => {
    // An hour of recording at the shipped defaults writes about 20 000
    // entries, so the recordings folder's zips are listed under the
    // recording directory caps, not the downloaded-tour default.
    const names = Array.from(
      { length: DEFAULT_ARCHIVE_LIMITS.maxEntries + 1 },
      (_, i) => `actions/${String(i + 1).padStart(6, '0')}.json`
    );
    const zip = new Blob([directoryOnlyZip(names)]);
    const { items, errors } = await extractRefPointEntriesFromZip(
      zip,
      'x.zip',
      isRefPointDefinitionShape,
      (def) => def.id
    );
    expect(items).toEqual([]);
    expect(errors).toEqual([]);
  });
});
