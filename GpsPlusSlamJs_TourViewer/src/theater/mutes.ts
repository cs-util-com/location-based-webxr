/**
 * Who is heard: the mute buttons of the strip, and an open sheet, which lets
 * only its own character be heard until somebody else is let in.
 *
 * Sidecar: `mutes.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import { pageActions, type PageRootState } from "./page-slice";
import { sheetOf } from "./pin-view";

/** Whether the voice of `actorId` is silent. Its figure moves all the same. */
export function isMuted(s: PageRootState, actorId: string): boolean {
  const { mutedIds, inSheetIds } = s.page;
  return sheetOf(s) === null
    ? mutedIds.includes(actorId)
    : !inSheetIds.includes(actorId);
}

/** What a tap on the mute button of `actorId` does: while a sheet is open it
 *  counts only for that long. */
export const mutePress = (s: PageRootState, actorId: string): UnknownAction =>
  sheetOf(s) === null
    ? pageActions.muteToggled(actorId)
    : pageActions.letInToggled(actorId);
