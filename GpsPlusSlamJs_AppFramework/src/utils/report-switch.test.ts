/**
 * The checkbox that switches the site's error reports.
 *
 * Why these tests matter: it is the only way a visitor has to object, so it
 * must show what is true (another tab's choice included), act at once, and
 * say so when the browser would not keep the choice.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  REPORT_SETTING_KEY,
  reportsAreOn,
  setReportsOn,
} from './report-setting';
import { mountReportSwitch, mountReportSwitches } from './report-switch';

let host: HTMLElement;
const box = (): HTMLInputElement => {
  const found = host.querySelector('input');
  if (found === null) throw new Error('no checkbox');
  return found;
};
const said = (): string =>
  host.querySelector('[role=status]')?.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  setReportsOn(true);
  host = document.createElement('div');
  document.body.replaceChildren(host);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('is ticked by default and switches the reports at once', () => {
  mountReportSwitch(host);
  expect(box().checked).toBe(true);
  expect(box().labels?.[0]?.textContent).toBe('Send error reports');
  box().click();
  expect(reportsAreOn()).toBe(false);
  expect(localStorage.getItem(REPORT_SETTING_KEY)).toBe('off');
  box().click();
  expect(reportsAreOn()).toBe(true);
  expect(said()).toBe('');
});

it("shows an earlier 'off', and another tab's choice while it stands", () => {
  setReportsOn(false);
  mountReportSwitch(host);
  expect(box().checked).toBe(false);
  localStorage.clear();
  window.dispatchEvent(
    new StorageEvent('storage', { key: REPORT_SETTING_KEY })
  );
  expect(box().checked).toBe(true);
});

it('says that an "off" could not be kept, and stays off', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  mountReportSwitch(host);
  box().click();
  expect(box().checked).toBe(false);
  expect(said()).toContain('only until you leave this page');
  box().click();
  expect(said()).toBe('');
});

it('links to what is sent only where no such link stands beside it', () => {
  mountReportSwitch(host);
  expect(host.querySelector('a')).toBeNull();
  host.replaceChildren();
  mountReportSwitch(host, { linksPrivacyPage: true });
  expect(host.querySelector('a')?.getAttribute('href')).toBe(
    '/legal/#privacy-reports'
  );
});

it('fills every place a page marked, and keeps them in step', () => {
  // Why: the tour page shows it to visitors and to creators at two places.
  document.body.innerHTML =
    '<p data-report-switch></p><p data-report-switch="with-link"></p><p></p>';
  mountReportSwitches(document);
  const boxes = [...document.querySelectorAll('input')];
  expect(boxes).toHaveLength(2);
  expect(document.querySelectorAll('a')).toHaveLength(1);
  boxes[0]?.click();
  expect(boxes.map((b) => b.checked)).toEqual([false, false]);
});
