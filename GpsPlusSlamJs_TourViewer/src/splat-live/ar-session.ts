/** Device boundary for the live page's AR measurement. */
import { applyChromiumProjectionLayerWorkaround } from "gps-plus-slam-app-framework/ar/chromium-camera-access-workaround";
import {
  buildSessionOptions,
  getDepthInfoFromFrame,
} from "gps-plus-slam-app-framework/ar/webxr-session";
import { WebGLRenderer } from "three";
import type { RequestAr } from "./ar-course.js";

export { isWebXRSupported } from "gps-plus-slam-app-framework/ar/webxr-session";

export function requestAr(overlay: HTMLElement): RequestAr {
  return async (events) => {
    const xr = navigator.xr;
    if (!xr) throw new Error("AR is unavailable.");
    applyChromiumProjectionLayerWorkaround();
    const session = await xr.requestSession(
      "immersive-ar",
      buildSessionOptions(overlay),
    );
    let renderer: WebGLRenderer | undefined;
    let space: XRReferenceSpace | null = null;
    const ended = new Promise<void>((resolve) =>
      session.addEventListener("end", () => resolve(), { once: true }),
    );
    try {
      const display = new WebGLRenderer({ alpha: true });
      renderer = display;
      display.xr.enabled = true;
      display.xr.setReferenceSpaceType("local-floor");
      await display.xr.setSession(session);
      space = display.xr.getReferenceSpace();
      if (!space) throw new Error("AR has no reference space.");
      const reference = space;
      reference.addEventListener("reset", events.reset);
      const features = session.enabledFeatures ?? [];
      let rejectSession: (reason: unknown) => void = () => {};
      const failure = new Promise<never>((_, reject) => {
        rejectSession = reject;
      });
      const close = () => {
        void session.end().catch(rejectSession);
      };
      display.domElement.addEventListener(
        "webglcontextlost",
        () => rejectSession(new Error("The AR graphics context was lost.")),
        { once: true },
      );
      events.ready(features, close);
      display.setAnimationLoop((_, frame?: XRFrame) => {
        if (!frame) return;
        try {
          // The renderer acquires the camera texture before this callback.
          const pose = frame.getViewerPose(reference) ?? null;
          if (features.includes("depth-sensing"))
            getDepthInfoFromFrame(frame, pose);
          display.clear();
          if (!pose) return events.frame(null);
          const { x, y, z } = pose.transform.position;
          events.frame(
            [x, y, z].every(Number.isFinite)
              ? { x, y, z, emulatedPosition: pose.emulatedPosition }
              : null,
          );
        } catch (err) {
          rejectSession(err);
        }
      });
      await Promise.race([ended, failure]);
    } catch (err) {
      await session.end().catch(() => undefined);
      throw err;
    } finally {
      space?.removeEventListener("reset", events.reset);
      renderer?.setAnimationLoop(null);
      renderer?.dispose();
    }
  };
}
