/**
 * The content of the test zip: numbered blocks whose bytes follow from their
 * number alone, so nothing but the checksums has to be remembered.
 *
 * @see zip-check-blocks.ts.md
 */

import type { ZipAppendEntry } from 'gps-plus-slam-app-framework/storage/zip-append';
import { crc32 } from 'gps-plus-slam-app-framework/utils/crc32';
import { mulberry32 } from 'gps-plus-slam-app-framework/utils/mulberry32';

export const MB = 1024 * 1024;

/** What an entry of the test zip must be when it is read back. */
export interface ExpectedEntry {
  readonly path: string;
  readonly size: number;
  readonly crc: number;
}

/** The bytes of block `number`: pseudo-random, so no two blocks are alike
 *  and a block of zeros (a hole in the file) never passes. */
export function blockBytes(number: number): Uint8Array<ArrayBuffer> {
  const random = mulberry32(number);
  const words = new Uint32Array(MB / 4);
  for (let i = 0; i < words.length; i += 1) {
    words[i] = random() * 0x1_0000_0000;
  }
  return new Uint8Array(words.buffer);
}

/** Entry `path` holding block `number`; `onExpected` gets its checksum when
 *  the bytes are made, so a large file never sits in memory whole. */
export function blockEntry(
  path: string,
  number: number,
  onExpected: (entry: ExpectedEntry) => void
): ZipAppendEntry {
  return {
    path,
    size: MB,
    read: () => {
      const bytes = blockBytes(number);
      onExpected({ path, size: bytes.byteLength, crc: crc32(bytes) });
      return Promise.resolve(new Blob([bytes]));
    },
  };
}

/** Path of old block `number` (from 1). */
export function blockPath(number: number): string {
  return `blocks/${String(number).padStart(6, '0')}.bin`;
}

/** A zip with no entry: only the end record. The test file starts as one,
 *  so its blocks are written by the append under test as well. */
export function emptyZip(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(22);
  bytes.set([0x50, 0x4b, 0x05, 0x06]);
  return bytes;
}
