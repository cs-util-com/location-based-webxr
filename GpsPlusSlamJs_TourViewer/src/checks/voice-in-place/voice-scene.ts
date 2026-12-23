/**
 * What is seen in AR: a king who stands and moves as the speaker did, with
 * rings before his mouth that widen to the side he speaks to.
 *
 * Sidecar: `voice-scene.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import * as THREE from "three";
import { createKing } from "./king-figure";
import { paintKing } from "./king-pictures";

export interface VoiceScene {
  /**
   * Draws `session`; `onFrame` gets the frame's time on the page's clock and
   * the phone's pose, `null` while unknown.
   */
  start(
    session: XRSession,
    onFrame: (timeMs: number, pose: Pose | null) => void,
  ): Promise<void>;
  /** The speaker, as the phone was held; every frame while the voice plays. */
  show(speaker: Pose): void;
  hide(): void;
  /** The rings light up with the voice, 0 to 1. */
  pulse(loudness: number): void;
  stop(): void;
}

function poseIn(frame: XRFrame, space: XRReferenceSpace): Pose | null {
  const viewer = frame.getViewerPose(space);
  if (!viewer || viewer.emulatedPosition) return null;
  const { position: p, orientation: q } = viewer.transform;
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/** Like a funnel drawn in outline: it reads from every side. */
function createRings() {
  return [0.05, 0.085, 0.12].map((radius, i) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.005, 12, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffb54d,
        transparent: true,
        depthWrite: false,
      }),
    );
    ring.position.z = 0.22 + i * 0.07;
    return ring;
  });
}

export function createVoiceScene(): VoiceScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.01, 50);
  const king = createKing(paintKing());
  const rings = createRings();
  king.head.add(...rings);
  king.object.visible = false;
  scene.add(king.object);

  return {
    async start(session, onFrame) {
      await renderer.xr.setSession(session);
      const space = renderer.xr.getReferenceSpace()!;
      renderer.setAnimationLoop((timeMs, frame) => {
        if (frame !== undefined) onFrame(timeMs, poseIn(frame, space));
        renderer.render(scene, camera);
      });
    },
    show(speaker) {
      king.pose(speaker);
      king.object.visible = true;
    },
    hide() {
      king.object.visible = false;
    },
    pulse(loudness) {
      const swell = Math.min(1, loudness * 4);
      rings.forEach(({ material }, i) => {
        material.opacity = (0.2 + 0.8 * swell) * (1 - i * 0.22);
      });
    },
    stop() {
      renderer.setAnimationLoop(null);
      king.dispose();
      renderer.dispose();
    },
  };
}
