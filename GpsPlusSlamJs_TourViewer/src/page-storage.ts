/**
 * The browser's storage for a page's own small data.
 *
 * @see page-storage.ts.md
 */

/** `localStorage`, or null where reading it throws (storage forbidden). */
export function pageStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
