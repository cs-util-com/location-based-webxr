/**
 * Test support: put a session object's open tour into a state through the
 * store, as `archive-open.ts` does, for tests that do not run an open. The
 * session's level views and the open tour's status are read-only views of
 * the store; these are the writes a real open dispatches.
 */
import type { QrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";

import {
  hostedLevelsUnreadable,
  tourDocumentActions,
} from "../tour-document.js";
import type { TourViewerSession } from "../tour-viewer-session.js";
import {
  viewerSessionActions,
  type ManifestStatus,
} from "../viewer-session-slice.js";

type Ctx = Pick<TourViewerSession, "store" | "openGeneration">;

/** The open tour's parsed levels for the current open (null: none). */
export function setLevels(
  ctx: Ctx,
  levels: ReadonlyMap<string, QrLevel> | null,
): void {
  ctx.store.dispatch(
    tourDocumentActions.levelsParsed({
      session: ctx.openGeneration,
      levels:
        levels === null
          ? null
          : [...levels].map(([id, level]) => ({ id, level })),
    }),
  );
}

/** The open tour's level file texts for the current open (null: the
 *  hosted levels cleared). */
export function setLevelTexts(
  ctx: Ctx,
  texts: ReadonlyMap<string, string> | null,
): void {
  const session = ctx.openGeneration;
  ctx.store.dispatch(
    texts === null
      ? tourDocumentActions.levelsCleared({ session })
      : tourDocumentActions.levelsArrived({
          session,
          texts: [...texts].map(([id, json]) => ({ id, json })),
        }),
  );
}

/** The current open's levels could not be read (true), or a failed read
 *  is cleared (false). */
export function setLevelsUnreadable(ctx: Ctx, unreadable: boolean): void {
  const session = ctx.openGeneration;
  if (unreadable) {
    ctx.store.dispatch(tourDocumentActions.levelsUnreadable({ session }));
  } else if (hostedLevelsUnreadable(ctx.store.getState().tourDocument)) {
    ctx.store.dispatch(tourDocumentActions.levelsCleared({ session }));
  }
}

/** A tour open in the store with its manifest in `status`, reached the
 *  way an open reaches it (closed, opening, opened, then the answer).
 *  `label` is what the creator's panel calls it (null: none shown). */
export function tourManifestIs(
  ctx: Pick<TourViewerSession, "store">,
  status: ManifestStatus,
  label: string | null = null,
): void {
  const { store } = ctx;
  store.dispatch(viewerSessionActions.tourClosed());
  store.dispatch(viewerSessionActions.opening());
  store.dispatch(viewerSessionActions.opened({ label }));
  if (status === "settled") store.dispatch(viewerSessionActions.settled());
  if (status === "broken") store.dispatch(viewerSessionActions.broken());
}
