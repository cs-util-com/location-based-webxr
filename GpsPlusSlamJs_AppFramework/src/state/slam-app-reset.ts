/**
 * `resetSlamAppState`: the one action that returns a `createSlamAppStore`
 * store to a fresh store's state, except for the slices its
 * `keepOnReset` option names.
 *
 * An app that records one session after another in one store dispatches it
 * between two recordings, where it would otherwise build a new store. Its
 * type sits outside every persisted slice prefix, so it is never written
 * into a recording. Kept slices still receive it and may clear part of
 * themselves (the `qrDetected` slice keeps only its history cap).
 *
 * Sidecar: `slam-app-reset.ts.md`.
 */

import { createAction } from '@reduxjs/toolkit';

export const resetSlamAppState = createAction('slamApp/resetState');
