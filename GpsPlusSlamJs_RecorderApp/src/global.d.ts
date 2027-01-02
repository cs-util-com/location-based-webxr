/**
 * Recorder-app-specific global TypeScript declarations.
 *
 * These extensions are used for E2E testing with Playwright, allowing tests to
 * call real application functions instead of simulating DOM interactions.
 *
 * NOTE: These hooks are only assigned in development mode (import.meta.env.DEV)
 * and are not assigned during unit tests (import.meta.env.VITEST is truthy).
 *
 * File System Access API types and common global declarations are provided by
 * gps-plus-slam-app-framework/types/global.d.ts.
 */

import type { RefPointPickerResult } from './ui/ref-point-picker';
import type { SessionSummaryData } from './ui/session-summary';

declare global {
  var __BUILD_COMMIT__: string | undefined;
  var __BUILD_TIME__: string | undefined;
  var __APP_VERSION__: string | undefined;
  var __LIB_VERSION__: string | undefined;
  var __FW_VERSION__: string | undefined;

  interface Window {
    /**
     * Test hooks exposed for Playwright E2E tests.
     * Only available in dev mode, not in unit tests or production.
     */
    testHooks?: {
      /** The in-recording settings wheel's values + touched flag, or null without `?debug=1` */
      getDebugWheelValues: () => Record<string, unknown> | null;
      /** Hide the setup modal as Enter AR does, so HUD controls behind it are clickable */
      hideSetupModal: () => void;
      showRecordingControls: () => void;
      showSessionSummary: (data: SessionSummaryData) => void;
      /** Start a recording without AR: fresh non-writing store, real startSession, RECORDING controls. */
      startRecordingWithoutAr: () => void;
      /** End that recording and show the real summary built from the store. */
      stopRecordingWithoutAr: () => void;
      /** Package that recording with a stand-in build that waits at 1 / 3 files. */
      packageRecordingWithoutAr: () => void;
      /** Finish that build: true gives the zip, false fails it. */
      finishPackagingWithoutAr: (ok: boolean) => void;
      /** A whole recording without AR, through the real handlers and storage. */
      recordWalkWithoutAr: (photos: number) => Promise<void>;
      /** Dispatch one action of the start screen's slice by its name. */
      startScreen: (name: string, payload?: unknown) => void;
      /** An opened folder with these recordings, their files missing. */
      listRecordings: (
        tours: Array<{
          filename: string;
          scenario: string;
          path: Array<{ lat: number; lng: number }>;
          lacksMapData?: boolean;
        }>
      ) => void;
      /** Show a real toast: attach on show, text written one task later and
       *  removal after its time are only fully seen in a browser. */
      showToast: (
        message: string,
        options?: { duration?: number; severity?: 'info' | 'warning' | 'error' }
      ) => void;
    };

    /**
     * Reference point picker API exposed for E2E testing.
     * Allows Playwright tests to trigger the real picker modal behavior.
     */
    refPointPickerApi?: {
      showRefPointPicker: () => Promise<RefPointPickerResult | null>;
    };
  }
}

// This export is required to make this file a module
export {};
