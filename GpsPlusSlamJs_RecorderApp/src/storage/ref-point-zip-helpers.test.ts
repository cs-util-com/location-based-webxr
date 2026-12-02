/**
 * Why these tests matter: `extractRefPointEntriesFromZip` reads the
 * reference points of every zip in the user's recordings folder, which
 * need not be zips the app wrote. Its reads must go through the archive
 * caps of `archive-limits.ts`: a valid definition padded past the text cap
 * would otherwise be inflated whole onto the heap and accepted.
 */

import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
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
