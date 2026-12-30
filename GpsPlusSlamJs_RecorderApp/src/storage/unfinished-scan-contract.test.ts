/**
 * Why this test matters: another page tells a person about a scan that waits in
 * the recorder, and reads the recorder's own list for it. Were the list, its
 * place or the lock's name to change here alone, that hint would silently stop.
 */
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import {
  hasUnfinishedScan,
  SPLAT_SCAN_SCENARIO,
} from 'gps-plus-slam-app-framework/storage/unfinished-scans';
import { expect, it } from 'vitest';

import { createPendingExportStore } from './pending-exports';
import {
  APP_DIR,
  SESSION_LOCK_PREFIX,
  sessionLockKey,
} from './session-folders';

it('is read by the splat page as this app writes it', async () => {
  const root = new MockOPFSDirectoryHandle(
    ''
  ) as unknown as FileSystemDirectoryHandle;
  const held: { name: string }[] = [];
  const nav = {
    storage: { getDirectory: () => Promise.resolve(root) },
    locks: {
      query: () => Promise.resolve({ held }),
    } as unknown as LockManager,
  };
  const store = createPendingExportStore(() =>
    root.getDirectoryHandle(APP_DIR, { create: true })
  );
  const scan = {
    ...{ sessionName: 'recording-1', scenarioName: SPLAT_SCAN_SCENARIO },
    recordedAt: 1,
  };
  expect(await hasUnfinishedScan(nav)).toBe(false);
  await store.add(scan);
  expect(await hasUnfinishedScan(nav)).toBe(true);
  held.push({ name: SESSION_LOCK_PREFIX + sessionLockKey(scan) });
  expect(await hasUnfinishedScan(nav)).toBe(false);
  held.length = 0;
  await store.markReleased(scan);
  expect(await hasUnfinishedScan(nav)).toBe(false);
});
