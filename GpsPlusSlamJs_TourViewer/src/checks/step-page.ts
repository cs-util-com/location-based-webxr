/**
 * What the check pages that go step by step share: results kept in the
 * browser, attempts that failed, and one file that leaves the page.
 *
 * Sidecar: `step-page.ts.md`.
 */

import {
  JSON_FILE_TYPE,
  shareOrDownloadBlob,
  type ShareOrDownloadDeps,
} from "gps-plus-slam-app-framework/storage";

/** An attempt that gave no result: refused, or broken off by an error. */
export interface Failure {
  readonly step: string;
  readonly at: string;
  /** The error's name and words. */
  readonly name: string;
  readonly message: string;
}

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

const isFailure = (v: unknown): v is Failure =>
  isObject(v) &&
  ["step", "at", "name", "message"].every((k) => typeof v[k] === "string");

export function failureOf(step: string, at: Date, error: unknown): Failure {
  const { name, message } =
    error instanceof Error
      ? error
      : { name: "unknown", message: String(error) };
  return { step, at: at.toISOString(), name, message };
}

/** The error in words for the person at the phone. */
export function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.name === "NotAllowedError"
    ? "The phone or the browser did not allow it."
    : // Some browser errors have a name and no words.
      error.message || error.name;
}

/**
 * Draws the page anew and gives the focus back: to the button at the same
 * place, when the draw replaced the one the person is on.
 */
export function drawKeepingFocus(doc: Document, draw: () => void): void {
  const before = doc.activeElement;
  const box = before?.closest("[id]") ?? null;
  const buttons = (): HTMLElement[] =>
    box === null ? [] : [...box.querySelectorAll("button")];
  const place = buttons().findIndex((button) => button === before);
  draw();
  if (before?.isConnected === true) return;
  buttons()[place]?.focus({ preventScroll: true });
}

export type PageStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * The browser's storage. A browser that forbids it throws on the look at
 * it; then one that keeps nothing, so the page warns before it is closed.
 */
export function browserStorage(doc: Document): PageStorage {
  try {
    return doc.defaultView!.localStorage;
  } catch {
    return {
      getItem: () => null,
      setItem() {
        throw new Error("The browser forbids its storage.");
      },
    };
  }
}

/** A thousandth is finer than anything these pages measure. */
export function roundNumbers(_key: string, value: unknown): unknown {
  if (typeof value !== "number" || Number.isInteger(value)) return value;
  // The limits of "silent" are smaller than that and stay as they are.
  return Math.abs(value) < 0.001 ? value : Math.round(value * 1000) / 1000;
}

/**
 * The lists the browser kept under a key: entries of another shape are
 * dropped, the others stay; empty when it is unreadable or blocked.
 */
export function loadKept<T>(
  storage: PageStorage,
  key: string,
  list: string,
  isEntry: (v: unknown) => v is T,
): { entries: T[]; failures: Failure[] } {
  let kept: unknown = null;
  try {
    kept = JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    // Damaged or blocked: the page starts empty.
  }
  const listOf = (name: string): unknown[] => {
    const value = isObject(kept) ? kept[name] : null;
    return Array.isArray(value) ? value : [];
  };
  return {
    entries: listOf(list).filter(isEntry),
    failures: listOf("failures").filter(isFailure),
  };
}

/** `false` when the browser refused to keep it beyond this visit. */
export function saveKept(
  storage: PageStorage,
  key: string,
  value: unknown,
): boolean {
  try {
    storage.setItem(key, JSON.stringify(value, roundNumbers));
    return true;
  } catch {
    return false;
  }
}

/** Hands the results file over and returns what to say about it. */
export async function shareResults(
  text: string,
  fileName: string,
  deps: ShareOrDownloadDeps | undefined,
): Promise<string> {
  const { delivered, route } = await shareOrDownloadBlob(
    new Blob([text], { type: JSON_FILE_TYPE.mimeType }),
    fileName,
    JSON_FILE_TYPE,
    deps,
  );
  if (!delivered) throw new Error("No file left the page.");
  return route === "share"
    ? "The file was shared."
    : "The file is in your downloads.";
}
