/**
 * WebXR side of `experimental-burst-photo-lab.html` (EXPERIMENTAL): checks
 * for AR, starts and stops the session with camera access, reads back the
 * burst after Capture, ends the session when it is full and runs the merge.
 * WebXR and the scene arrive through small interfaces, so all of it is
 * tested with fakes.
 *
 * Sidecar: `burst-lab-session.ts.md`.
 */

import {
  createBurstCollector,
  cropGrab,
  LAB_MERGE_BUDGET_BYTES,
  labMergeBytes,
  runLabMerge,
  withinLabBudget,
  type BurstCollector,
  type LabGrab,
} from './burst-lab-burst';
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
    onFrame: (grab: () => LabGrab | null) => void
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
}

export interface BurstLab {
  checkSupport(): Promise<boolean>;
  /** Start AR, or end it while it runs. */
  toggle(): Promise<void>;
  /** Start reading back the burst; only while AR runs. */
  capture(): void;
}

/** Frames in a row without a camera image before the capture gives up. */
const MAX_MISSES = 60;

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
  let state: LabState = 'checking';
  let session: XrSessionLike | null = null;
  let collector: BurstCollector | null = null;
  let cropSize = 0;
  let misses = 0;
  /** Counts starts, so a late result of an older start leaves a newer one alone. */
  let starts = 0;

  const setState = (next: LabState) => {
    state = next;
    view.setState(next);
  };

  const merge = (settings: LabSettings) => {
    const frames = collector?.frames ?? [];
    collector = null;
    try {
      view.showResult(runLabMerge(frames, { scale: settings.scale }));
      view.status('Done. Compare the two pictures below.', 'info');
    } catch (error) {
      view.status(`The merge failed: ${message(error)}`, 'error');
    }
    setState('idle');
  };

  const onEnd = () => {
    session = null;
    if (state === 'merging') return;
    if (state === 'capturing') {
      collector = null;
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
      setState('idle');
      if (!quiet)
        view.status(`AR may already have ended: ${message(error)}`, 'error');
    }
  };

  const giveUp = () => {
    collector = null;
    setState('idle');
    view.status(
      'No camera image arrived: was camera access granted? AR ended.',
      'error'
    );
    void endSession(true);
  };

  const onFrame = (grab: () => LabGrab | null) => {
    if (!collector || state !== 'capturing') return;
    const g = grab();
    if (!g) {
      misses += 1;
      if (misses > MAX_MISSES) giveUp();
      return;
    }
    misses = 0;
    if (!collector.add(cropGrab(g, cropSize))) return;
    const settings = deps.settings();
    setState('merging');
    view.status(`Merging ${collector.frames.length} frames...`, 'info');
    void endSession();
    deps.defer(() => merge(settings));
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
      'Aim at fine detail, hold still, then press Capture burst.',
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
      if (!withinLabBudget(settings)) {
        const mb = (bytes: number) => Math.round(bytes / 1e6);
        view.status(
          `${settings.frames} frames at ${settings.cropSize} px and ${settings.scale}x ` +
            `need about ${mb(labMergeBytes(settings))} MB, over the lab's memory budget ` +
            `of ${mb(LAB_MERGE_BUDGET_BYTES)} MB. Pick fewer frames, a smaller crop or 1x.`,
          'error'
        );
        return;
      }
      collector = createBurstCollector(settings.frames);
      cropSize = settings.cropSize;
      misses = 0;
      setState('capturing');
      view.status('Capturing: hold still...', 'info');
    },
  };
}
