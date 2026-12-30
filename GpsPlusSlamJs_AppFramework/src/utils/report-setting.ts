/**
 * The site's one switch for error reports: on unless this browser holds an
 * "off".
 *
 * NOT IN AN APP'S STORE, on purpose: one setting serves every app of the
 * site, reporting starts before any store exists, and every report asks
 * again before it leaves, so another tab's "off" holds here too.
 *
 * Imports nothing, so a page without the error service can show the switch.
 *
 * The start page's package keeps a copy of this file for the privacy page; a
 * repository test fails when the code of the two differs.
 *
 * @see report-setting.ts.md
 */

/** The `localStorage` key: `off`, or absent. */
export const REPORT_SETTING_KEY = 'error-reports';

const OFF = 'off';

/** The channel to the site's workers, which have no `localStorage`. */
const CHANNEL = 'error-reports';

/** What page and worker say to each other (`report-setting-workers.ts`). */
export type ReportChannelMessage =
  | { readonly kind: 'ask' }
  | { readonly kind: 'answer' | 'change'; readonly on: boolean };

/** An "off" the browser would not store: it holds until this page goes. */
let isOffHere = false;

const listeners = new Set<(on: boolean) => void>();

/** Whether the browser holds an "off"; undefined when it will not say. */
function storedOff(): boolean | undefined {
  try {
    return localStorage.getItem(REPORT_SETTING_KEY) === OFF;
  } catch {
    return undefined;
  }
}

/** Whether reports may be sent now. Never throws. */
export function reportsAreOn(): boolean {
  return !isOffHere && storedOff() !== true;
}

/** The channel, or undefined where the browser has none. */
export function openReportChannel(): BroadcastChannel | undefined {
  try {
    return new BroadcastChannel(CHANNEL);
  } catch {
    return undefined;
  }
}

/**
 * Switches the reports of the whole site on or off, at once. Never throws.
 *
 * @returns whether the choice is kept for the next visit. An "off" that is
 *   not kept still holds in this page.
 */
export function setReportsOn(on: boolean): boolean {
  try {
    if (on) localStorage.removeItem(REPORT_SETTING_KEY);
    else localStorage.setItem(REPORT_SETTING_KEY, OFF);
  } catch {
    // Read back below.
  }
  const isKept = on ? storedOff() !== true : storedOff() === true;
  isOffHere = !on && !isKept;
  const channel = openReportChannel();
  channel?.postMessage({ kind: 'change', on } satisfies ReportChannelMessage);
  channel?.close();
  tellListeners();
  return isKept;
}

function tellListeners(): void {
  const on = reportsAreOn();
  for (const listener of listeners) listener(on);
}

function onStorage(event: StorageEvent): void {
  // A null key: another tab cleared the whole storage.
  if (event.key === REPORT_SETTING_KEY || event.key === null) tellListeners();
}

/**
 * Calls `listener` after a change in this page or in another tab.
 *
 * @returns the call that ends it
 */
export function onReportsChange(listener: (on: boolean) => void): () => void {
  if (listeners.size === 0) globalThis.addEventListener?.('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      globalThis.removeEventListener?.('storage', onStorage);
    }
  };
}
