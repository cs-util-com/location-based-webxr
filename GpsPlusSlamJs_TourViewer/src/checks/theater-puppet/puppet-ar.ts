/**
 * AR for the puppet page: the phone's place in each frame and the mesh of the
 * room, built from the phone's depth, both in the phone's own coordinates.
 *
 * Sidecar: `puppet-ar.ts.md`.
 */

import {
  getArWorldGroup,
  initAR,
  registerXrFrameUpdate,
} from "gps-plus-slam-app-framework/ar";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import type { Object3D } from "three";
import { trackingStore } from "../../theater/ar-stage";
import { knownPose } from "../../theater/pose-track";
import { createRoomDepth } from "../../theater/room-depth";
import type { Triangles } from "../../theater/room-mesh";

export interface PuppetArHandlers {
  /** `null`: the phone does not know its place. */
  readonly onFrame: (timeS: number, dt: number, phone: Pose | null) => void;
  readonly onRoom: (triangles: Triangles) => void;
  /** The phone found its place anew: every place from before is another. */
  readonly onReset: () => void;
  /** This phone gives no depth, so there will be no mesh. */
  readonly onNoDepth: () => void;
  readonly onEnded: () => void;
}

/** Starts AR over `overlay`, from within a tap, and shows `content` in it.
 *  Rejects when the browser or the person refuses, and leaves nothing
 *  behind. */
export async function openPuppetAr(
  overlay: HTMLElement,
  content: Object3D,
  handlers: PuppetArHandlers,
): Promise<void> {
  const room = createRoomDepth();
  let release = (): void => undefined;
  let forget = (): void => undefined;
  await initAR(
    overlay,
    {
      enableCameraAccess: false,
      enableCameraTextureAcquisition: false,
      enableDepthSensingFeature: true,
      enableCss3dRenderer: false,
    },
    {},
    {
      tracking: { store: trackingStore(() => forget()) },
      depth: { onCaptured: room.onCaptured, onUnavailable: handlers.onNoDepth },
      onSessionEnd() {
        release();
        handlers.onEnded();
      },
    },
  );

  const world = getArWorldGroup()!;
  content.matrixAutoUpdate = false;
  content.matrix.copy(WEBXR_TO_NUE);
  content.matrixWorldNeedsUpdate = true;
  world.add(content);
  release = () => {
    room.release();
    content.removeFromParent();
  };
  forget = () => {
    room.moved(null);
    handlers.onReset();
  };
  room.read(true);

  let shown: Triangles | null = null;
  registerXrFrameUpdate(({ pose, dt, elapsed }) => {
    const triangles = room.triangles();
    if (triangles !== null && triangles !== shown) {
      shown = triangles;
      handlers.onRoom(triangles);
    }
    handlers.onFrame(elapsed, dt, knownPose(pose));
  });
}
