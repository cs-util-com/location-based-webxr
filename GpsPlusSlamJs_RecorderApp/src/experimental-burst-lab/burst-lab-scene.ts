/**
 * The lab's AR scene (EXPERIMENTAL): runs a WebXR session on the renderer,
 * calls `onFrame` once per XR frame with a camera readback, and cleans up
 * when the session ends. The renderer and the readback arrive through
 * small interfaces, so the order of start and cleanup is tested with
 * fakes; `burst-lab-main.ts` supplies three.js and the camera blit.
 *
 * Sidecar: `burst-lab-scene.ts.md`.
 */

import type { LabGrab } from './burst-lab-burst';
import type { LabScene, XrSessionLike } from './burst-lab-session';

/** The part of three.js's WebGLRenderer the scene uses. */
export interface LabRenderer {
  readonly xr: {
    setSession(session: XRSession): Promise<void>;
    getReferenceSpace(): XRReferenceSpace | null;
  };
  readonly domElement: { readonly style: { display: string } };
  setAnimationLoop(
    callback: ((time: number, frame?: XRFrame) => void) | null
  ): void;
  /** Draw the (empty) scene for this frame. */
  render(): void;
}

/** The camera readback. */
export interface LabReadback {
  /** This frame's camera image with its pose, or null without one. */
  grab(frame: XRFrame, space: XRReferenceSpace, timeMs: number): LabGrab | null;
  /** Free the readback target; called when the session ends. */
  release(): void;
}

export function createLabScene(
  renderer: LabRenderer,
  readback: LabReadback
): LabScene {
  // The newest session started: the renderer is shared, so the end of an
  // older session must leave a newer one's loop and canvas alone.
  let current: XrSessionLike | null = null;
  return {
    async start(session, onFrame) {
      current = session;
      // Listen before the await: setSession spans a browser round trip,
      // and an end inside it must still stop the loop and hide the canvas.
      let ended = false;
      session.addEventListener('end', () => {
        if (current !== session) return;
        ended = true;
        renderer.setAnimationLoop(null);
        renderer.domElement.style.display = 'none';
        readback.release();
      });
      await renderer.xr.setSession(session as unknown as XRSession);
      // A newer start may have begun during the await: it owns the
      // renderer, so this start leaves its loop and canvas alone.
      if (ended || current !== session) return;
      renderer.domElement.style.display = '';
      const space = renderer.xr.getReferenceSpace();
      renderer.setAnimationLoop((time, frame) => {
        if (frame && space)
          onFrame(() => readback.grab(frame, space, time), time);
        renderer.render();
      });
    },
  };
}
