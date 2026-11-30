/**
 * Why this test matters: `diagnostics/logs.txt` reaches a zip only through
 * this list; a contributor dropped here would silently ship every
 * recording without its log, and no other test would notice.
 */
import { describe, expect, it, vi } from 'vitest';

import { buildZipContributors } from './zip-contributors';
import type { SessionLogCollector } from './session-log-collector';
import type { SessionRuntime } from './session-runtime';
import type { RecorderStore } from '../state/recorder-store';
import type { RecordingOptions } from '../state/recording-options';

describe('buildZipContributors', () => {
  it('writes the session log as diagnostics/logs.txt', async () => {
    const collector: SessionLogCollector = {
      text: () => '# 1 log lines\nthe session log\n',
      close: vi.fn(),
    };
    const runtime = {
      currentSessionName: 'session',
      latestQrAnchorOutcomes: [],
      logCollector: collector,
    } as unknown as SessionRuntime;

    const contributors = buildZipContributors(runtime, {
      getStore: () => ({}) as RecorderStore,
      getQrSightingFeeder: () => null,
      getRecordingOptions: () => ({}) as RecordingOptions,
    });
    const diagnostics = contributors.filter((c) => c.subdir === 'diagnostics');
    expect(diagnostics).toHaveLength(1);

    const files: Array<[string, Blob]> = [];
    await diagnostics[0]!.contribute((path, blob) => {
      files.push([path, blob]);
      return Promise.resolve();
    });
    expect(files.map(([path]) => path)).toEqual(['logs.txt']);
    expect(await files[0]![1].text()).toContain('the session log');
  });
});
