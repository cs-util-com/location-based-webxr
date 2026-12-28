import fc from 'fast-check';
import { expect, it } from 'vitest';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { checkZipFile } from './zip-check-verdict';
import { MB } from './zip-check-blocks';
import {
  makeTestZip,
  readBytes,
  writeBytes,
} from '../test-utils/zip-check-test-file';

/** Behind the first block's header, whose length no test should know. */
const PAYLOAD_FROM = 200;

// Why this matters: a false "whole" is the costliest error of this page, and
// a browser can stop its copy at any byte.
it('never calls a damaged file whole', async () => {
  const { handle, old, oldBytes } = await makeTestZip(
    new MockOPFSDirectoryHandle(''),
    1
  );
  const whole = await readBytes(handle);
  const added = { path: 'added/000001.bin', size: MB, crc: 1 };
  const damage = fc.oneof(
    fc
      .integer({ min: 0, max: whole.length - 1 })
      .map((length) => whole.slice(0, length)),
    fc
      .tuple(
        fc.integer({ min: PAYLOAD_FROM, max: MB }),
        fc.integer({ min: 1, max: 255 })
      )
      .map(([at, bits]) => {
        const changed = whole.slice();
        changed[at]! ^= bits;
        return changed;
      })
  );
  await fc.assert(
    fc.asyncProperty(damage, async (bytes) => {
      await writeBytes(handle, bytes);
      const verdict = await checkZipFile(handle, { old, oldBytes, added });
      expect(verdict.kind).toBe('broken');
    }),
    { numRuns: 40 }
  );
});
