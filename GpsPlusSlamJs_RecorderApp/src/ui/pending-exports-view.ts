/**
 * The setup screen's "Not shared yet" list: one row per recording whose
 * zip never left the device, each with "Package zip" (then "Share zip"
 * once packaged) and "Remove from list". The mapping from the store is pure (`describePendingExports`); the
 * DOM part draws it into `#pending-exports`. See pending-exports-view.ts.md.
 */

import {
  selectPendingExports,
  type PendingExportsState,
} from '../state/pending-exports-slice';
import { followStore, type StoreRef } from '../state/store-ref';
import { packagingProgressLabel } from './session-export-view';

export const PACKAGE_LABEL = '📦 Package zip';
/** The busy label before the first progress report. */
export const PACKAGE_BUSY_LABEL = packagingProgressLabel(0, 0);
export const SHARE_LABEL = '📤 Share zip';
export const SHARE_BUSY_LABEL = 'Sharing…';
export const DISMISS_LABEL = 'Remove from list';
/** What a zip rebuilt from the stored files holds, and what it cannot. */
export const RECOVERED_ZIP_NOTE =
  'The zip holds the recording and its reference points, not the COLMAP points, QR levels or session log.';

interface PendingExportRow {
  readonly sessionName: string;
  readonly detail: string;
  readonly packageLabel: string;
  readonly busy: boolean;
  /** Every button is disabled while any row is busy. */
  readonly disabled: boolean;
}

export interface PendingExportsView {
  readonly hidden: boolean;
  readonly rows: readonly PendingExportRow[];
}

function formatWhen(ms: number): string {
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
}

export function describePendingExports(
  state: PendingExportsState
): PendingExportsView {
  const anyBusy = state.busySession !== null;
  return {
    hidden: state.entries.length === 0,
    rows: state.entries.map((e) => {
      const busy = e.sessionName === state.busySession;
      const ready = e.sessionName === state.readySession;
      const when = formatWhen(e.recordedAt);
      const idleLabel = ready ? SHARE_LABEL : PACKAGE_LABEL;
      const busyLabel = ready
        ? SHARE_BUSY_LABEL
        : state.progress
          ? packagingProgressLabel(
              state.progress.filesDone,
              state.progress.filesTotal
            )
          : PACKAGE_BUSY_LABEL;
      return {
        sessionName: e.sessionName,
        detail: when ? `${e.scenarioName} · ${when}` : e.scenarioName,
        packageLabel: busy ? busyLabel : idleLabel,
        busy,
        disabled: anyBusy,
      };
    }),
  };
}

export interface PendingExportsHandlers {
  readonly onPackage: (sessionName: string) => void;
  readonly onDismiss: (sessionName: string) => void;
}

const BUTTON =
  'px-3 py-2 rounded-lg text-sm font-medium text-white transition-all disabled:opacity-60';

function button(
  action: 'package' | 'dismiss',
  label: string,
  row: PendingExportRow
): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.action = action;
  b.dataset.session = row.sessionName;
  b.className = `${BUTTON} ${
    action === 'package'
      ? 'bg-green-600 hover:bg-green-500 disabled:cursor-wait'
      : 'bg-gray-600 hover:bg-gray-500 disabled:cursor-not-allowed'
  }`;
  b.textContent = label;
  b.disabled = row.disabled;
  if (action === 'package') b.setAttribute('aria-busy', String(row.busy));
  return b;
}

function rowElement(row: PendingExportRow): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'p-2 rounded bg-gray-800/60 space-y-2';
  li.dataset.session = row.sessionName;
  const name = document.createElement('p');
  name.className = 'font-mono text-xs break-all';
  name.textContent = row.sessionName;
  const detail = document.createElement('p');
  detail.className = 'text-xs text-gray-300';
  detail.textContent = row.detail;
  const note = document.createElement('p');
  note.className = 'text-xs text-gray-400';
  note.textContent = RECOVERED_ZIP_NOTE;
  const actions = document.createElement('div');
  actions.className = 'flex gap-2';
  actions.append(
    button('package', row.packageLabel, row),
    button('dismiss', DISMISS_LABEL, row)
  );
  li.append(name, detail, note, actions);
  return li;
}

/**
 * Bind the list to its section and return the renderer. Without the
 * section (older markup, tests) the renderer does nothing.
 */
export function initPendingExportsView(
  root: HTMLElement | null,
  handlers: PendingExportsHandlers
): (view: PendingExportsView) => void {
  const list = root?.querySelector<HTMLElement>('#pending-exports-list');
  if (!root || !list) return () => {};
  list.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const b = target.closest<HTMLButtonElement>('button[data-action]');
    if (!b || b.disabled) return;
    const session = b.dataset.session;
    if (!session) return;
    if (b.dataset.action === 'package') handlers.onPackage(session);
    else if (b.dataset.action === 'dismiss') handlers.onDismiss(session);
  });
  return (view) => {
    root.classList.toggle('hidden', view.hidden);
    list.replaceChildren(...view.rows.map(rowElement));
  };
}

interface ViewStore {
  getState(): { pendingExports?: PendingExportsState };
  subscribe(listener: () => void): () => void;
}

/**
 * Draw the list from the current store and every store swap. `onAttached`
 * runs on each attachment, so a fresh store loads the durable list.
 */
export function wirePendingExportsView<T extends ViewStore>(
  storeRef: StoreRef<T>,
  render: (view: PendingExportsView) => void,
  onAttached: () => void
): () => void {
  return followStore(storeRef, (store) => {
    let last: PendingExportsState | null = null;
    const draw = (): void => {
      const s = selectPendingExports(store.getState());
      if (s === last) return;
      last = s;
      render(describePendingExports(s));
    };
    draw();
    onAttached();
    return store.subscribe(draw);
  });
}
