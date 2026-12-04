import { describe, expect, it, vi } from 'vitest';
import type { StorageBackend } from 'gps-plus-slam-app-framework/storage/storage-backend';
import { createMutableStorageBackend } from './mutable-storage-backend';

function spyBackend() {
  return {
    createSession: vi.fn(() => Promise.resolve({ sessionName: 'real' })),
    listSessions: vi.fn(() => Promise.resolve(['a'])),
    writeAction: vi.fn(() => Promise.resolve()),
    writeFrame: vi.fn(() => Promise.resolve()),
    writeSessionMetadata: vi.fn(() => Promise.resolve()),
  } satisfies StorageBackend;
}

describe('createMutableStorageBackend', () => {
  // Why this test matters: the app's one store writes its recordings
  // through this backend; until it is muted, every call must reach the
  // real storage unchanged, or a recording loses actions.
  it('forwards every call until muted', async () => {
    const inner = spyBackend();
    const backend = createMutableStorageBackend(inner);
    const at = new Date(0);
    await expect(backend.createSession(at, 'park')).resolves.toEqual({
      sessionName: 'real',
    });
    await expect(backend.listSessions()).resolves.toEqual(['a']);
    await backend.writeAction({ type: 'x' }, 1);
    const blob = new Blob(['f']);
    await backend.writeFrame(blob, 2);
    await backend.writeSessionMetadata({} as never);
    expect(inner.createSession).toHaveBeenCalledWith(at, 'park');
    expect(inner.writeAction).toHaveBeenCalledWith({ type: 'x' }, 1);
    expect(inner.writeFrame).toHaveBeenCalledWith(blob, 2);
    expect(inner.writeSessionMetadata).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: the e2e harness records without AR on the one
  // store and has no recording folder. Muted, nothing reaches the real
  // storage and nothing fails, so no write counts as failed in the
  // summary the spec reads.
  it('writes nothing once muted, and never fails', async () => {
    const inner = spyBackend();
    const backend = createMutableStorageBackend(inner);
    backend.mute();
    await expect(backend.createSession(new Date(0))).resolves.toHaveProperty(
      'sessionName'
    );
    await expect(backend.listSessions()).resolves.toEqual([]);
    await expect(backend.writeAction({ type: 'x' }, 1)).resolves.toBe(
      undefined
    );
    await backend.writeFrame(new Blob(['f']), 1);
    await backend.writeSessionMetadata({} as never);
    for (const fn of Object.values(inner)) expect(fn).not.toHaveBeenCalled();
  });
});
