/**
 * The live resources an AR session owns, as one named record.
 *
 * These seven slots share a single lifecycle: they are filled while an AR
 * session is being wired up and nulled again by the disposers registered in
 * `utils/ar-session-scope.ts`. They used to be seven module-level `let`s in
 * `main.ts`, which forced every consumer to be a `main.ts` closure — that is
 * what kept `handleEnterAR` from being split apart.
 *
 * The contract they encode, which was previously only prose in `main.ts`:
 * **readers hold the record and read a slot at FIRE time, not at wiring
 * time.** A per-frame callback built before `initAR` therefore picks up a
 * visualizer created after it, and a slot nulled at teardown reads back as
 * `null` instead of stranding a disposed object. Anything that captured
 * `resources.statsOverlay` into its own variable would break that contract.
 *
 * Deliberately NOT in here: `activeImageQualityAnalyzer`. It is scoped to a
 * *recording*, not to the AR session (recordings start and stop within one
 * session), so it has a different lifecycle and stays where its owner is.
 */

import type { RelocalizationFeed } from 'gps-plus-slam-app-framework/ar/relocalization-feed';
import type { QrSightingFeeder } from '../qr/qr-sighting-feeder';
import type { CapturedCameraFrame } from 'gps-plus-slam-app-framework/ar/captured-camera-frame';

/** The frame-consuming surface both QR controllers share. */
export interface QrFrameSink {
  offerFrame(frame: CapturedCameraFrame): void;
  reset(): void;
}
import type { LeafletMapOverlay } from 'gps-plus-slam-app-framework/visualization/leaflet-map-overlay';
import type { CameraFollower } from 'gps-plus-slam-app-framework/visualization/camera-follower';
import type { AlignmentLerper } from 'gps-plus-slam-app-framework/visualization/alignment-lerper';
import type { PerfStatsOverlayHandle } from 'gps-plus-slam-app-framework/visualization/perf-stats-overlay';
import type { RefPointViewWiring } from '../ui/ref-point-view-wiring';
import type { RevisitCorrectionWiring } from './wire-revisit-correction';
import type { FrameBlobCache } from '../visualization/frame-blob-cache';
import type { ViewCoverageHandle } from '../visualization/wire-view-coverage';

export interface ArSessionResources {
  /**
   * Leaflet CSS3D overlay. Created lazily on the first map toggle rather
   * than at Enter-AR, so this slot can stay null for a whole session.
   */
  mapOverlay: LeafletMapOverlay | null;
  /** GPS-aligned anchor the map and compass cubes parent into. */
  cameraFollower: CameraFollower | null;
  /** Smooths alignment-matrix transitions on `arWorldGroup`. */
  alignmentLerper: AlignmentLerper | null;
  /** FPS/ms/MB panels, advanced once per rendered XR frame. */
  statsOverlay: PerfStatsOverlayHandle | null;
  /**
   * Records ARCore relocalizations into the current store; the tracking
   * hooks tell it to forget the earlier poses.
   */
  relocalizationFeed: RelocalizationFeed | null;
  /** Thin RAW QR producer fed by the framework's camera-frame callback. */
  /**
   * Whatever consumes camera frames for QR this session — the thin RAW
   * producer, or the level-consuming tracking controller. Typed by what the
   * frame callback actually needs rather than by either controller, because
   * the two differ only in a status union nothing here reads.
   */
  qrProducer: QrFrameSink | null;
  /** The session's QR sighting fold — read at save time by the level
   *  contributor and live by the HUD readout. */
  qrSightingFeeder: QrSightingFeeder | null;
  /** 3D ref-point spheres + live-map markers, following each recording. */
  refPointViews: RefPointViewWiring | null;
  /** The revisit correction (off by default); captures and depth samples go to it. */
  revisitCorrection: RevisitCorrectionWiring | null;
  /** Counts the photos that saw each spot, for the lines of a scan for a
   *  splat; null in the normal recorder. */
  viewCoverage: Pick<ViewCoverageHandle, 'onCapture'> | null;
  /**
   * In-memory blobs of the captured frames, for the live frame tiles. Exists
   * only while the tiles are wired: a session without them keeps no JPEG in
   * memory, and switching them off drops what was cached.
   */
  liveFrameBlobs: FrameBlobCache | null;
  /**
   * Stops loading official boundary points (only with `?surveyPoints=1`). A
   * slot, because the end of the session must stop a request at once, and
   * the scope is disposed only at the next Enter AR.
   */
  stopSurveyPointLoading: (() => void) | null;
}

/** A record with every slot empty — one per app, reused across sessions. */
export function createArSessionResources(): ArSessionResources {
  return {
    mapOverlay: null,
    cameraFollower: null,
    alignmentLerper: null,
    statsOverlay: null,
    relocalizationFeed: null,
    qrProducer: null,
    qrSightingFeeder: null,
    refPointViews: null,
    revisitCorrection: null,
    viewCoverage: null,
    liveFrameBlobs: null,
    stopSurveyPointLoading: null,
  };
}
