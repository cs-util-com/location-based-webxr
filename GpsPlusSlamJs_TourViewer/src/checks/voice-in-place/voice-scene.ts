/**
 * What is seen in AR: a glowing ball where the voice is, with rings
 * widening to the side it speaks to.
 *
 * Sidecar: `voice-scene.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import * as THREE from "three";
import type { Place } from "./voice-sound";

const BALL_M = 0.09;

export interface VoiceScene {
  /** Draws `session`; `onFrame` gets the phone's pose, `null` while unknown. */
  start(
    session: XRSession,
    onFrame: (pose: Pose | null) => void,
  ): Promise<void>;
  show(place: Place): void;
  hide(): void;
  /** Swells with the voice, 0 to 1. */
  pulse(loudness: number): void;
  stop(): void;
}

function poseIn(frame: XRFrame, space: XRReferenceSpace): Pose | null {
  const viewer = frame.getViewerPose(space);
  if (!viewer || viewer.emulatedPosition) return null;
  const { position: p, orientation: q } = viewer.transform;
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/** The ball with its glow, and the rings; it speaks along its own +z. */
function createMarker() {
  const marker = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, color: number, opacity = 1) => {
    const material = new THREE.MeshBasicMaterial({
      color,
      opacity,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    marker.add(mesh);
    return mesh;
  };
  const ball = new THREE.SphereGeometry(BALL_M, 48, 32);
  const glow = [2, 1.8, 1.6, 1.4, 1.2].map((size) => {
    const shell = add(ball, 0xffa640);
    shell.scale.setScalar(size);
    return shell;
  });
  add(ball, 0xffe3b0);
  // Like a funnel drawn in outline: it reads from every side.
  const rings = [0.06, 0.1, 0.14].map((radius, i) => {
    const ring = add(new THREE.TorusGeometry(radius, 0.006, 12, 64), 0xffb54d);
    ring.position.z = 0.17 + i * 0.08;
    return ring;
  });
  return { marker, glow, rings };
}

export function createVoiceScene(): VoiceScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.01, 50);
  const { marker, glow, rings } = createMarker();
  marker.visible = false;
  scene.add(marker);

  return {
    async start(session, onFrame) {
      await renderer.xr.setSession(session);
      const space = renderer.xr.getReferenceSpace()!;
      renderer.setAnimationLoop((_, frame) => {
        if (frame !== undefined) onFrame(poseIn(frame, space));
        renderer.render(scene, camera);
      });
    },
    show({ position, facing }) {
      marker.position.copy(position);
      marker.lookAt(position.clone().add(facing));
      marker.visible = true;
    },
    hide() {
      marker.visible = false;
    },
    pulse(loudness) {
      const swell = Math.min(1, loudness * 4);
      marker.scale.setScalar(1 + 0.25 * swell);
      for (const { material } of glow) material.opacity = 0.08 + 0.12 * swell;
      rings.forEach(({ material }, i) => {
        material.opacity = (0.35 + 0.65 * swell) * (1 - i * 0.22);
      });
    },
    stop() {
      renderer.setAnimationLoop(null);
      renderer.dispose();
    },
  };
}
