/**
 * The splat viewer's address: how many stretches to hold, and which walk of
 * which page to open. Pure.
 *
 * @see viewer-options.ts.md
 */

import { type HandOverAsk, isAskedVersion } from "./hand-over.js";
import { KEPT_STRETCHES } from "./near-stretches.js";

export interface ViewerOptions {
  /** The most stretches held at once. */
  readonly keep: number;
  /** The walk another page hands over, or null for a file to be chosen. */
  readonly handOver: HandOverAsk | null;
}

const wholeFrom1 = (text: string | null): number | null => {
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 ? n : null;
};

/** `?stretches=N&from=<page>&stretch=N&version=first|sharper`; anything else counts as not given. */
export function viewerOptions(search: string, phone: boolean): ViewerOptions {
  const asked = new URLSearchParams(search);
  const from = asked.get("from") ?? "";
  const version = asked.get("version");
  const handOver = /^[0-9a-f]+$/.test(from)
    ? {
        from,
        stretch: wholeFrom1(asked.get("stretch")),
        ...(isAskedVersion(version) ? { version } : {}),
      }
    : null;
  const keep =
    wholeFrom1(asked.get("stretches")) ??
    KEPT_STRETCHES[phone ? "phone" : "computer"];
  const most = handOver === null ? Infinity : KEPT_STRETCHES.handedOver;
  return { keep: Math.min(keep, most), handOver };
}
