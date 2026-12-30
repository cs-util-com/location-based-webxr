/**
 * The switch as a worker knows it.
 *
 * Why these tests matter: a worker can run for minutes and has no way to read
 * the setting itself; an "off" that did not reach it would not be one.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setReportsOn } from './report-setting';
import { answerWorkers, followReportSetting } from './report-setting-workers';

beforeEach(() => {
  localStorage.clear();
  setReportsOn(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a worker', () => {
  it('hears an "off" while it runs, and an "on" after it', async () => {
    // Why: a worker has no localStorage. Without the channel a city build
    // that runs for minutes would go on reporting after the visitor's "off".
    answerWorkers();
    const worker = followReportSetting();
    await worker?.settled;
    expect(worker?.isOn()).toBe(true);
    setReportsOn(false);
    await vi.waitFor(() => expect(worker?.isOn()).toBe(false));
    setReportsOn(true);
    await vi.waitFor(() => expect(worker?.isOn()).toBe(true));
  });

  it('learns of an "off" that came while its file was loading', async () => {
    // Why: the name a worker gets is as old as the request for its file,
    // which takes seconds on a slow line.
    answerWorkers();
    setReportsOn(false);
    const worker = followReportSetting();
    await worker?.settled;
    expect(worker?.isOn()).toBe(false);
  });

  it('is not followed where the browser has no channel', () => {
    // Why: a worker that cannot be switched off must not start.
    vi.stubGlobal('BroadcastChannel', undefined);
    expect(followReportSetting()).toBeUndefined();
    expect(() => answerWorkers()).not.toThrow();
    expect(() => setReportsOn(false)).not.toThrow();
  });
});
