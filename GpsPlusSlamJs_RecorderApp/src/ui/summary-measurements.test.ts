// @vitest-environment jsdom
/**
 * Why these tests matter: the summary is where the numbers are taken home
 * from. A copy that failed without a word would leave the person with nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeasurementListItem } from '../measuring/measurement-list';
import { extractElementById } from '../test-utils/html-fixtures';
import { renderSummaryMeasurements } from './summary-measurements';

const ITEMS: MeasurementListItem[] = [
  { title: 'Line', value: '2.00 m', details: ['Level distance: 2.00 m'] },
  { title: 'Area', value: null, details: ['It has no size.'] },
];
const block = () => document.getElementById('summary-measurements-block')!;
const button = () =>
  document.getElementById('btn-copy-measurements') as HTMLButtonElement;

beforeEach(() => {
  document.body.innerHTML = extractElementById('summary-measurements-block');
});
afterEach(() => vi.unstubAllGlobals());

describe('renderSummaryMeasurements', () => {
  it('lists every measurement', () => {
    renderSummaryMeasurements(ITEMS);
    expect(block().classList.contains('hidden')).toBe(false);
    const lines = [...block().querySelectorAll('li')].map((li) =>
      [...li.querySelectorAll('span, div:not(:has(span))')].map(
        (e) => e.textContent
      )
    );
    expect(lines).toEqual([
      ['1. Line', '2.00 m', 'Level distance: 2.00 m'],
      ['2. Area', 'No size', 'It has no size.'],
    ]);
  });

  // Why: most recordings measure nothing, and an empty box would ask why.
  it('shows nothing when nothing was measured', () => {
    expect(block().classList.contains('hidden')).toBe(true);
    renderSummaryMeasurements(ITEMS);
    renderSummaryMeasurements([]);
    expect(block().classList.contains('hidden')).toBe(true);
    renderSummaryMeasurements(undefined);
    expect(block().classList.contains('hidden')).toBe(true);
    document.body.innerHTML = '';
    expect(() => renderSummaryMeasurements(ITEMS)).not.toThrow();
  });

  it('copies the list as text and says so', async () => {
    let finish = (): void => {};
    const writeText = vi.fn(
      (_text: string) => new Promise<void>((resolve) => (finish = resolve))
    );
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    renderSummaryMeasurements(ITEMS);
    expect(button().textContent).toBe('Copy as text');
    button().click();
    expect(button().textContent).toBe('Copying…');
    expect(button().disabled).toBe(true);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0]![0]).toMatch(/^Measurements\n1\. Line: 2/);
    finish();
    await vi.waitFor(() => expect(button().textContent).toBe('Copied'));
    expect(button().disabled).toBe(false);
  });

  it.each([
    [
      'refuses',
      { clipboard: { writeText: () => Promise.reject(new Error()) } },
    ],
    ['is missing', {}],
  ])('says when the clipboard %s, and can be tried again', async (_, nav) => {
    vi.stubGlobal('navigator', nav);
    renderSummaryMeasurements(ITEMS);
    button().click();
    await vi.waitFor(() =>
      expect(button().textContent).toBe('Could not copy. Try again')
    );
    expect(button().disabled).toBe(false);
  });
});
