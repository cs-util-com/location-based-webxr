/**
 * The site's switch for error reports: where it is kept and who hears of it.
 *
 * Why these tests matter: "off" is a visitor's objection. It has to hold at
 * once, after a reload and in another tab, and when the
 * browser refuses to keep it, the page has to say so rather than pretend.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  REPORT_SETTING_KEY,
  onReportsChange,
  reportsAreOn,
  setReportsOn,
} from './report-setting';

beforeEach(() => {
  localStorage.clear();
  setReportsOn(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A browser whose storage refuses every write. */
function refuseWrites(): void {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
}

describe('the setting', () => {
  it('is on until switched off, and stores nothing but the "off"', () => {
    // Why: the privacy page says that only an "off" is kept on the device.
    expect(reportsAreOn()).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(setReportsOn(false)).toBe(true);
    expect(localStorage.getItem(REPORT_SETTING_KEY)).toBe('off');
    expect(reportsAreOn()).toBe(false);
    expect(setReportsOn(true)).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(reportsAreOn()).toBe(true);
  });

  it("follows another tab's choice at the next question", () => {
    // Why: the switch is one per site; a tab opened earlier must obey too.
    localStorage.setItem(REPORT_SETTING_KEY, 'off');
    expect(reportsAreOn()).toBe(false);
  });

  it('stays off in this page when "off" cannot be stored, and says so', () => {
    refuseWrites();
    expect(setReportsOn(false)).toBe(false);
    expect(reportsAreOn()).toBe(false);
    expect(setReportsOn(true)).toBe(true);
    expect(reportsAreOn()).toBe(true);
  });

  it('survives a browser that refuses storage altogether', () => {
    // Why: reading localStorage itself throws where site data is blocked;
    // that must neither break the page's start nor lose an "off".
    vi.stubGlobal('localStorage', undefined);
    expect(reportsAreOn()).toBe(true);
    expect(setReportsOn(false)).toBe(false);
    expect(reportsAreOn()).toBe(false);
  });

  it('tells its listeners of a change here and in another tab', () => {
    const heard: boolean[] = [];
    const stop = onReportsChange((on) => heard.push(on));
    setReportsOn(false);
    localStorage.removeItem(REPORT_SETTING_KEY);
    window.dispatchEvent(
      new StorageEvent('storage', { key: REPORT_SETTING_KEY })
    );
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    expect(heard).toEqual([false, true]);
    stop();
    setReportsOn(false);
    expect(heard).toHaveLength(2);
  });
});
