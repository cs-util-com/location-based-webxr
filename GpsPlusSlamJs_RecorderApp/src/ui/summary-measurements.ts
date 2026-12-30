/**
 * The measurements on the summary: a list of all of them and one button that
 * copies it as text. Nothing is shown when nothing was measured.
 *
 * @see summary-measurements.ts.md
 */
import { copyWithFeedback } from 'gps-plus-slam-app-framework/utils/copy-with-feedback';
import {
  measurementsAsText,
  type MeasurementListItem,
} from '../measuring/measurement-list';

const COPY_LABEL = 'Copy as text';

/** Does nothing on a page without the block. */
export function renderSummaryMeasurements(
  items: readonly MeasurementListItem[] = []
): void {
  const block = document.getElementById('summary-measurements-block');
  const list = document.getElementById('summary-measurements');
  const copy = document.getElementById(
    'btn-copy-measurements'
  ) as HTMLButtonElement | null;
  if (!block || !list || !copy) return;
  block.classList.toggle('hidden', items.length === 0);
  list.replaceChildren(...items.map(itemElement));
  copy.textContent = COPY_LABEL;
  copy.onclick = () => {
    void copyWithFeedback(copy, measurementsAsText(items), writer(), {
      busy: 'Copying…',
      done: 'Copied',
      failed: 'Could not copy. Try again',
    });
  };
}

/** Undefined where there is no clipboard, as on a page without https. */
const writer = (): ((text: string) => Promise<void>) | undefined => {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  return clipboard && ((text) => clipboard.writeText(text));
};

function itemElement(item: MeasurementListItem, index: number): HTMLElement {
  const element = document.createElement('li');
  const head = document.createElement('div');
  head.className = 'flex justify-between gap-3 text-sm text-white';
  const title = document.createElement('span');
  title.textContent = `${index + 1}. ${item.title}`;
  const value = document.createElement('span');
  value.className = 'font-bold whitespace-nowrap';
  value.textContent = item.value ?? 'No size';
  head.append(title, value);
  element.append(head);
  for (const detail of item.details) {
    const line = document.createElement('div');
    line.className = 'text-xs text-gray-400';
    line.textContent = detail;
    element.append(line);
  }
  return element;
}
