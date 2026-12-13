/**
 * WebXR side of `experimental-burst-photo-lab.html` (EXPERIMENTAL): checks
 * for AR, starts and stops the session with camera access, reads back the
 * burst after Capture (honouring frame spacing and skipping duplicate
 * camera images), ends the session when it is full, runs the merge, and
 * exports the last burst as a ZIP via the framework's share-or-download
 * path. WebXR and the scene arrive through small interfaces, so all of it
 * is tested with fakes.
 *
 * Sidecar: `burst-lab-session.ts.md`.
 */

import {
  shareOrDownloadBlob,
  ZIP_FILE_TYPE,
  type ShareOrDownloadResult,
} from 'gps-plus-slam-app-framework/storage';
import {
  assertSameFrameSize,
  createBurstCollector,
  frameOfGrab,
  LAB_MERGE_BUDGET_BYTES,
  labPeakBytes,
  runLabMerge,
  withinLabBudget,
  type BurstCollector,
  type LabFrame,
  type LabFrameSize,
  type LabGrab,
} from './burst-lab-burst';
import {
  buildBurstExportZip,
  burstExportFilename,
  type BurstExportInput,
} from './burst-lab-export';
import type { BurstLabView, LabSettings, LabState } from './burst-lab-page';

export interface XrSessionLike {
  end(): Promise<void>;
  addEventListener(type: 'end', listener: () => void): void;
}

interface XrSessionInit {
  readonly requiredFeatures: readonly string[];
  readonly optionalFeatures?: readonly string[];
  readonly domOverlay: { readonly root: Element };
}

export interface XrSystemLike {
  isSessionSupported(mode: 'immersive-ar'): Promise<boolean>;
  requestSession(
    mode: 'immersive-ar',
    init: XrSessionInit
  ): Promise<XrSessionLike>;
}

/** The renderer: runs the session and calls `onFrame` once per XR frame. */
export interface LabScene {
  start(
    session: XrSessionLike,
    onFrame: (grab: () => LabGrab | null, timeMs: number) => void
  ): Promise<void>;
}

export interface BurstLabDeps {
  readonly xr: XrSystemLike | undefined;
  readonly overlayRoot: Element;
  readonly scene: LabScene;
  readonly view: BurstLabView;
  readonly settings: () => LabSettings;
  /** Run after the page has painted the merging state (normally a timeout). */
  readonly defer: (fn: () => void) => void;
  /** Hand the built ZIP blob to the share sheet or download (defaults to `shareOrDownloadBlob`). */
  readonly exportZip?: (
    blob: Blob,
    filename: string
  ) => Promise<ShareOrDownloadResult>;
}

export interface BurstLab {
  checkSupport(): Promise<boolean>;
  /** Start AR, or end it while it runs. */
  toggle(): Promise<void>;
  /** Start reading back the burst; only while AR runs. */
  capture(): void;
  /** Pack and share/download the last completed burst as a ZIP. */
  save(): Promise<void>;
}

/**
 * Time past the frame spacing after which a camera that stops delivering
 * ends the capture: a repeated image counts from the last kept frame, a
 * frame without an image (lost tracking, or no camera access) from the
 * last frame that had one. Both bounds are in time, not frames: the XR
 * loop runs at 30-60 Hz, so a bound in frames would end a burst after
 * 1-2 s, inside a short stall. 3 s rides out a camera stall
 * (relocalisation, exposure re-lock) or a brief loss of tracking and
 * keeps a tester holding still from waiting long. Provisional: no stall
 * length was measured on a phone.
 */
const CAMERA_STALL_MS = 3000;

/** The page's shortest burst. */
const FEWEST_FRAMES = 8;

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Why the browser refused the session, in words the operator can act on.
 * Only the session request is mapped: a `NotSupportedError` from the
 * renderer has its own reason, and keeps the browser's text.
 */
const sessionRefusal = (error: unknown) =>
  error instanceof Error && error.name === 'NotSupportedError'
    ? 'this browser cannot give camera access together with the panel overlay, and the lab needs both.'
    : message(error);

export function createBurstLab(deps: BurstLabDeps): BurstLab {
  const { view } = deps;
  const exportZip =
    deps.exportZip ??
    ((blob: Blob, filename: string) =>
      shareOrDownloadBlob(blob, filename, ZIP_FILE_TYPE));
  let state: LabState = 'checking';
  let session: XrSessionLike | null = null;
  let collector: BurstCollector | null = null;
  let captureSettings: LabSettings | null = null;
  let lastExport: BurstExportInput | null = null;
  let saving = false;
  /**
   * XR time of the burst's last frame that had a camera image, or of its
   * first attempt while none had; null before the first attempt.
   */
  let lastImageMs: number | null = null;
  /** Starts the merge of a full burst once AR has ended; null when none waits. */
  let pendingMerge: (() => void) | null = null;
  /** Counts starts, so a late result of an older start leaves a newer one alone. */
  let starts = 0;

  const setState = (next: LabState) => {
    state = next;
    view.setState(next);
  };

  const merge = (
    settings: LabSettings,
    frames: readonly LabFrame[],
    skippedDuplicates: number
  ) => {
    try {
      const result = runLabMerge(frames, {
        scale: settings.scale,
        merge: settings.merge,
        skippedDuplicates,
      });
      view.showResult(result);
      // The 8-bit frames themselves: Save needs nothing else.
      lastExport = { frames, settings, result };
      view.status(
        'Done. Flip between Merged and Single below, or Save burst.',
        'info'
      );
    } catch (error) {
      view.status(`The merge failed: ${message(error)}`, 'error');
    }
    setState('idle');
  };

  const onEnd = () => {
    session = null;
    if (state === 'merging') {
      pendingMerge?.();
      return;
    }
    if (state === 'capturing') {
      collector = null;
      captureSettings = null;
      view.status('AR ended before the burst was full; try again.', 'error');
    }
    setState('idle');
  };

  /**
   * End the session. A rejecting end() fires no 'end' event, so the page
   * drops the session here; outside a merge it also resets and, unless
   * `quiet` (an error is already shown), shows the failure.
   */
  const endSession = async (quiet = false) => {
    const s = session;
    if (!s) return;
    try {
      await s.end();
    } catch (error) {
      if (session !== s) return;
      session = null;
      // A merge already holds the frames and sets the state itself.
      if (state === 'merging') return;
      collector = null;
      captureSettings = null;
      setState('idle');
      if (!quiet)
        view.status(`AR may already have ended: ${message(error)}`, 'error');
    }
  };

  const giveUp = (reason: string) => {
    collector = null;
    captureSettings = null;
    setState('idle');
    view.status(reason, 'error');
    void endSession(true);
  };

  const finishBurst = (active: BurstCollector, settings: LabSettings) => {
    const frames = [...active.frames];
    const skippedDuplicates = active.skippedDuplicates;
    collector = null;
    captureSettings = null;
    setState('merging');
    view.status(`Merging ${frames.length} frames...`, 'info');
    // The merge holds the main thread for seconds: it starts once the
    // session has ended, so the immersive teardown never waits behind it.
    // The end() promise or the 'end' event, whichever comes first, says so.
    const start = () => {
      if (pendingMerge !== start) return;
      pendingMerge = null;
      deps.defer(() => merge(settings, frames, skippedDuplicates));
    };
    pendingMerge = start;
    void endSession().then(start);
  };

  /**
   * A frame without a camera image: give up once it comes more than
   * `CAMERA_STALL_MS` plus the spacing after the last frame that had one.
   */
  const missingImage = (timeMs: number, spacingMs: number) => {
    lastImageMs ??= timeMs;
    if (timeMs - lastImageMs <= CAMERA_STALL_MS + spacingMs) return;
    giveUp(
      `No camera image with a pose for about ${CAMERA_STALL_MS / 1000} s: AR lost tracking, ` +
        'or camera access was not granted. AR ended.'
    );
  };

  /**
   * A skipped duplicate: give up once it comes more than
   * `CAMERA_STALL_MS` plus the spacing after the last kept frame.
   */
  const repeatedImage = (
    lastKept: LabFrame | undefined,
    frame: LabFrame,
    spacingMs: number
  ) => {
    if (
      !lastKept ||
      frame.timeMs - lastKept.timeMs <= CAMERA_STALL_MS + spacingMs
    ) {
      return;
    }
    giveUp(
      `No new camera image for about ${CAMERA_STALL_MS / 1000} s: the camera image is not changing ` +
        '(a stalled camera, or a scene too still to tell frames apart). AR ended.'
    );
  };

  /**
   * Says why `settings` are over the memory budget, or null when they are
   * within it. `whole` is the real camera image size, once known.
   */
  const overBudget = (
    settings: LabSettings,
    whole?: LabFrameSize
  ): string | null => {
    if (withinLabBudget(settings, whole)) return null;
    const mb = (bytes: number) => Math.round(bytes / 1e6);
    const size =
      settings.cropSize !== 'whole'
        ? `${settings.cropSize} px`
        : whole
          ? `whole frames of ${whole.width} x ${whole.height} px`
          : 'whole frames';
    const method =
      settings.scale === 1
        ? `the ${settings.merge} method`
        : 'the drizzle merge';
    return (
      `${settings.frames} frames at ${size} and ${settings.scale}x with ${method} ` +
      `need about ${mb(labPeakBytes(settings, whole))} MB, over the lab's memory budget ` +
      `of ${mb(LAB_MERGE_BUDGET_BYTES)} MB. ` +
      // At the real size only the single-frame denoise of a whole frame
      // gets here (the page disables the rest): fewer frames or a square
      // crop are what can help.
      (!whole
        ? 'Pick fewer frames, a smaller crop, 1x or the single-frame denoise.'
        : withinLabBudget({ ...settings, frames: FEWEST_FRAMES }, whole)
          ? `Pick ${FEWEST_FRAMES} frames or a square crop.`
          : 'Pick a square crop.')
    );
  };

  /**
   * Whether `frame` may join the burst. A frame of another size than the
   * first ends the burst and AR (the phone turned). The first frame tells
   * the real size of a whole frame, which the page decided at the nominal
   * size: a burst over the budget stops before the frame is held, and AR
   * keeps running for smaller settings. Once the first frame is kept, the
   * last burst goes, so two bursts are not held at once, and a refused
   * burst leaves the last one saveable.
   */
  const admit = (
    active: BurstCollector,
    settings: LabSettings,
    frame: LabFrame
  ): boolean => {
    const first = active.frames[0];
    if (first) {
      try {
        assertSameFrameSize([first, frame]);
      } catch (error) {
        // The size message is a clause for other sentences; on its own
        // it starts one.
        const text = message(error);
        giveUp(`${text.charAt(0).toUpperCase()}${text.slice(1)} AR ended.`);
        return false;
      }
      return true;
    }
    const refusal =
      settings.cropSize === 'whole' ? overBudget(settings, frame.rgba) : null;
    if (refusal) {
      collector = null;
      captureSettings = null;
      setState('running');
      view.status(refusal, 'error');
      return false;
    }
    lastExport = null;
    view.dropBurst();
    return true;
  };

  const onFrame = (grab: () => LabGrab | null, timeMs: number) => {
    if (!collector || !captureSettings || state !== 'capturing') return;
    if (!collector.readyFor(timeMs)) return;
    const g = grab();
    if (!g) {
      missingImage(timeMs, captureSettings.spacingMs);
      return;
    }
    lastImageMs = timeMs;
    const frame = frameOfGrab(g, captureSettings.cropSize);
    if (!admit(collector, captureSettings, frame)) return;
    const lastKept = collector.frames.at(-1);
    const duplicatesBefore = collector.skippedDuplicates;
    const full = collector.add(frame);
    if (collector.skippedDuplicates > duplicatesBefore) {
      repeatedImage(lastKept, frame, captureSettings.spacingMs);
      return;
    }
    if (full) finishBurst(collector, captureSettings);
  };

  const start = async (xr: XrSystemLike) => {
    const attempt = ++starts;
    setState('starting');
    let s: XrSessionLike;
    try {
      s = await xr.requestSession('immersive-ar', {
        requiredFeatures: ['camera-access', 'dom-overlay'],
        domOverlay: { root: deps.overlayRoot },
      });
    } catch (error) {
      view.status(`Could not start AR: ${sessionRefusal(error)}`, 'error');
      setState('idle');
      return;
    }
    session = s;
    // Only the current session's end counts: a session dropped after a
    // failed start must not reset a newer one.
    s.addEventListener('end', () => {
      if (session === s) onEnd();
    });
    try {
      await deps.scene.start(s, onFrame);
    } catch (error) {
      // A session granted before the scene failed is ended, not kept. The
      // page shows the failure first, so a late end event cannot overwrite
      // it; a failure that arrives after a newer start leaves that start
      // alone.
      if (attempt === starts) {
        session = null;
        view.status(`Could not start AR: ${message(error)}`, 'error');
        setState('idle');
      }
      void s.end().catch(() => undefined);
      return;
    }
    // AR ended while the scene was starting: the page is already idle.
    if (session !== s) return;
    setState('running');
    view.status(
      'Aim at fine detail, hold steady, then press Capture burst.',
      'info'
    );
  };

  return {
    async checkSupport() {
      const ok = deps.xr
        ? await deps.xr.isSessionSupported('immersive-ar').catch(() => false)
        : false;
      setState(ok ? 'idle' : 'unavailable');
      view.status(
        ok
          ? 'Ready. Press Start AR.'
          : 'This browser has no WebXR AR (Android Chrome with ARCore needed).',
        ok ? 'info' : 'error'
      );
      return ok;
    },
    async toggle() {
      if (session) {
        await endSession();
        return;
      }
      if (deps.xr) await start(deps.xr);
    },
    capture() {
      if (state !== 'running') return;
      const settings = deps.settings();
      // The page offers only settings within the budget, but a browser
      // can restore a form state it never offered.
      const refusal = overBudget(settings);
      if (refusal) {
        view.status(refusal, 'error');
        return;
      }
      // A save holds the burst it packs: a second burst next to it would
      // be over the budget. The page disables Capture while a save runs;
      // a click that still arrives is ignored.
      if (saving) return;
      // The last burst stays saveable until this one keeps its first
      // frame (see admit).
      collector = createBurstCollector(settings.frames, {
        spacingMs: settings.spacingMs,
      });
      captureSettings = settings;
      lastImageMs = null;
      setState('capturing');
      view.status('Capturing: hold steady...', 'info');
    },
    async save() {
      // Held here: capture() is ignored while saving, but the input stays fixed.
      const input = lastExport;
      if (!input || saving) return;
      saving = true;
      view.setSaving(true);
      try {
        // Yield once so "Saving..." paints before synchronous PNG encoding runs.
        await new Promise<void>((resolve) => deps.defer(resolve));
        const blob = await buildBurstExportZip(input);
        const outcome = await exportZip(blob, burstExportFilename());
        if (!outcome.delivered) {
          view.status('Burst zip was not saved.', 'info');
        } else if (outcome.route === 'share') {
          view.status('Burst zip handed to the share sheet.', 'info');
        } else {
          view.status('Burst zip saved.', 'info');
        }
      } catch (error) {
        view.status(`Could not save burst: ${message(error)}`, 'error');
      } finally {
        saving = false;
        view.setSaving(false);
      }
    },
  };
}
