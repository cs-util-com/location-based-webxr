/**
 * Entry point of `camera-to-ar-check.html`: gives the flow the real camera,
 * WebXR, a three.js scene with one mark, and the clipboard.
 *
 * @see camera-to-ar-main.ts.md
 */

import * as THREE from 'three';
import { applyChromiumProjectionLayerWorkaround } from 'gps-plus-slam-app-framework/ar/chromium-camera-access-workaround';
import { buildSessionOptions } from 'gps-plus-slam-app-framework/ar/webxr-session';
import { copyWithFeedback } from 'gps-plus-slam-app-framework/utils/copy-with-feedback';
import {
  createCheckFlow,
  errorName,
  type ArScene,
  type CheckCamera,
} from './camera-to-ar-flow';
import { createCheckPage } from './camera-to-ar-page';
import { createCheckStore } from './camera-to-ar-slice';
import { reportText, requestedWay } from './camera-to-ar-view';

function createCamera(
  video: HTMLVideoElement,
  still: HTMLCanvasElement
): CheckCamera {
  let stream: MediaStream | null = null;
  const stop = (): void => {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
  };
  return {
    async asks() {
      try {
        const name = 'camera' as PermissionName;
        const { state } = await navigator.permissions.query({ name });
        return state === 'prompt';
      } catch {
        return true; // The browser does not say: explain rather than not.
      }
    },
    async open() {
      stop();
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      video.srcObject = stream;
      await video.play();
    },
    isLive: () =>
      stream?.getTracks().some((track) => track.readyState === 'live') ?? false,
    freeze() {
      still.width = video.videoWidth;
      still.height = video.videoHeight;
      still.getContext('2d')?.drawImage(video, 0, 0);
    },
    stop,
  };
}

function createScene(): ArScene<XRSession> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const mark = new THREE.Mesh(
    new THREE.TorusKnotGeometry(0.08, 0.025, 96, 16),
    new THREE.MeshNormalMaterial()
  );
  scene.add(mark);

  /** One metre in front of the phone, at its height. */
  function placeMark({ position, matrix }: XRRigidTransform): void {
    const ahead = new THREE.Vector3(0, 0, -1)
      .transformDirection(new THREE.Matrix4().fromArray(matrix))
      .setY(0)
      .normalize();
    mark.position.set(position.x, position.y, position.z).add(ahead);
    mark.visible = true;
  }

  return {
    async start(session, onDrawn, onError) {
      mark.visible = false;
      let ended = false;
      session.addEventListener('end', () => {
        ended = true;
        renderer.setAnimationLoop(null);
      });
      await renderer.xr.setSession(session);
      if (ended) return;
      renderer.setAnimationLoop((_time, frame) => {
        try {
          const space = renderer.xr.getReferenceSpace();
          const pose = frame && space && frame.getViewerPose(space);
          if (pose && !mark.visible) placeMark(pose.transform);
          renderer.render(scene, camera);
          if (frame) onDrawn(Boolean(pose));
        } catch (error) {
          onError(error);
        }
      });
    },
  };
}

// As the recorder does, before any session: without it Chrome can crash
// when a session has camera access.
applyChromiumProjectionLayerWorkaround();

const store = createCheckStore(requestedWay(location.search));
const page = createCheckPage(document);
const render = (): void => page.render(store.getState());

// Built before the tap, so the times hold the change alone and not the
// making of a renderer. Without WebGL the camera part still works.
let scene: ArScene<XRSession>;
try {
  scene = createScene();
} catch (error) {
  const failure = new Error(`No WebGL: ${errorName(error)}`);
  scene = { start: () => Promise.reject(failure) };
}

const flow = createCheckFlow<XRSession>({
  store,
  camera: createCamera(page.video, page.still),
  requestSession() {
    if (!navigator.xr) throw new Error('This browser has no WebXR');
    return navigator.xr.requestSession(
      'immersive-ar',
      // The recorder's own options with its default settings.
      buildSessionOptions(page.overlayRoot)
    );
  },
  scene,
  now: () => performance.now(),
});

page.copyButton.addEventListener('click', () => {
  const text = reportText(store.getState(), {
    browser: navigator.userAgent,
    build: globalThis.__BUILD_COMMIT__ ?? 'dev',
  });
  void copyWithFeedback(
    page.copyButton,
    text,
    navigator.clipboard && ((t) => navigator.clipboard.writeText(t)),
    {
      busy: 'Copying...',
      done: 'Copied',
      failed: 'Copy failed: copy the text below',
      onFailed: () => page.showText(text),
    }
  );
});

page.connect(flow);
store.subscribe(render);
render();
void flow.openCamera();
