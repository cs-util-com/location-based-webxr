/**
 * Entry point of `experimental-burst-photo-lab.html` (EXPERIMENTAL).
 * Supplies the real dependencies (WebXR, a three.js renderer with camera
 * access, the camera readback) to the scene, session and page modules;
 * all behaviour and every test live there.
 *
 * Not reachable from the recorder's own entry, and the page is linked from
 * nothing (`burst-lab-isolation.test.ts`).
 *
 * Sidecar: `burst-lab-main.ts.md`.
 */

import * as THREE from 'three';
import { CameraBlitCapture } from 'gps-plus-slam-app-framework/ar/camera-blit-capture';
import { applyChromiumProjectionLayerWorkaround } from 'gps-plus-slam-app-framework/ar/chromium-camera-access-workaround';
import { intrinsicsFromProjection } from 'gps-plus-slam-app-framework/ar/qr/qr-pose';
import {
  acquireCameraTexture,
  type XRCameraLike,
} from 'gps-plus-slam-app-framework/ar/xr-camera-texture';
import type { LabGrab } from './burst-lab-burst';
import { createBurstLabPage } from './burst-lab-page';
import { createLabScene } from './burst-lab-scene';
import {
  createBurstLab,
  type LabScene,
  type XrSystemLike,
} from './burst-lab-session';

function cameraTimestampOf(
  xrCamera: XRCameraLike | undefined
): number | undefined {
  const raw = (xrCamera as { timestamp?: unknown } | undefined)?.timestamp;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

function createScene(): LabScene {
  const renderer = new THREE.WebGLRenderer({ alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  renderer.domElement.style.display = 'none';
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.01, 50);
  let capture: CameraBlitCapture | null = null;

  /** Read the camera image of this frame back, with its pose and intrinsics. */
  const grab = (
    frame: XRFrame,
    space: XRReferenceSpace,
    timeMs: number
  ): LabGrab | null => {
    const view = frame.getViewerPose(space)?.views[0];
    const xrCamera = (view as { camera?: XRCameraLike } | undefined)?.camera;
    const texture = acquireCameraTexture(renderer, xrCamera ?? null);
    if (!view || !texture) return null;
    capture ??= new CameraBlitCapture();
    capture.resizeIfNeeded(texture.width, texture.height);
    const t0 = performance.now();
    const rgba = capture.captureToRgba(renderer, texture.texture);
    const readbackMs = performance.now() - t0;
    if (!rgba) return null;
    const { position: p, orientation: q } = view.transform;
    const cameraTimestamp = cameraTimestampOf(xrCamera);
    return {
      rgba,
      pose: { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] },
      intrinsics: intrinsicsFromProjection(
        Array.from(view.projectionMatrix) as unknown as Parameters<
          typeof intrinsicsFromProjection
        >[0],
        rgba.width,
        rgba.height
      ),
      timeMs,
      readbackMs,
      ...(cameraTimestamp !== undefined ? { cameraTimestamp } : {}),
    };
  };

  return createLabScene(
    {
      xr: renderer.xr,
      domElement: renderer.domElement,
      setAnimationLoop: (callback) => renderer.setAnimationLoop(callback),
      render: () => renderer.render(scene, camera),
    },
    {
      grab,
      release: () => {
        capture?.dispose();
        capture = null;
      },
    }
  );
}

applyChromiumProjectionLayerWorkaround();

const page = createBurstLabPage(document);
const lab = createBurstLab({
  xr: (navigator as { xr?: unknown }).xr as XrSystemLike | undefined,
  overlayRoot: page.overlayRoot,
  scene: createScene(),
  view: page.view,
  settings: () => page.settings(),
  defer: (fn) => setTimeout(fn, 50),
});
page.connect(lab);
void lab.checkSupport();
