import { describe, expect, it } from 'vitest';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import {
  blockBytes,
  blockEntry,
  blockPath,
  MB,
  type ExpectedEntry,
} from './zip-check-blocks';

describe('the blocks of the test zip', () => {
  // Why this matters: only the checksum is remembered across a kill, so a
  // block must be the same each time, and two swapped blocks must differ.
  it('are 1 MB each, repeatable and different from each other', () => {
    expect(blockBytes(1).byteLength).toBe(MB);
    expect(crc32(blockBytes(1))).toBe(crc32(blockBytes(1)));
    expect(crc32(blockBytes(1))).not.toBe(crc32(blockBytes(2)));
  });

  // Why this matters: the reported checksum is what the file is judged by.
  it('report the checksum of the bytes they hand out', async () => {
    const seen: ExpectedEntry[] = [];
    const entry = blockEntry(blockPath(7), 7, (e) => seen.push(e));
    const bytes = new Uint8Array(await (await entry.read()).arrayBuffer());
    expect(seen).toEqual([
      { path: 'blocks/000007.bin', size: MB, crc: crc32(bytes) },
    ]);
  });
});
