import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { dropEmptyFile } from './drop-empty-file';
import { MockFSDirectoryHandle } from '../test-utils/browser-mocks';

describe('dropEmptyFile (properties)', () => {
  // Why this test matters: whatever the folder holds, the cleanup removes the
  // named file exactly when it is empty, and never touches another file.
  it('removes the named file iff it is empty, and leaves the others', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(
          fc.stringMatching(/^[a-z]{1,8}\.json$/),
          fc.string({ maxLength: 4 }),
          { maxKeys: 6 }
        ),
        fc.stringMatching(/^[a-z]{1,8}\.json$/),
        async (files, target) => {
          const dir = new MockFSDirectoryHandle('session');
          for (const [name, content] of Object.entries(files))
            dir.addFile(name, content);

          await dropEmptyFile(dir, target);

          for (const [name, content] of Object.entries(files)) {
            const present = await dir.getFileHandle(name).then(
              () => true,
              () => false
            );
            expect(present).toBe(name !== target || content.length > 0);
          }
        }
      )
    );
  });
});
