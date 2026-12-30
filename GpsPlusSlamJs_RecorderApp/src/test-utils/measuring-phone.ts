/**
 * A made-up phone in front of known marks: gives XR frames to the measuring
 * mode and presses its controls. Test-only.
 *
 * @see measuring-phone.ts.md
 */
import * as THREE from 'three';
import type { XrFrameContext } from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';

type FrameSink = (context: Pick<XrFrameContext, 'pose' | 'elapsed'>) => void;

/** Two frames this far apart fill the time a hand needs to count as still. */
const FRAME_MS = 100;

export function createMeasuringPhone(onXrFrame: FrameSink) {
  let ms = 1000;

  function poseAt(eye: Vector3, target: Vector3): XRViewerPose {
    const camera = new THREE.PerspectiveCamera(
      60,
      window.innerWidth / window.innerHeight
    );
    camera.position.set(...eye);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
    return {
      views: [
        {
          transform: { matrix: camera.matrixWorld.elements },
          projectionMatrix: camera.projectionMatrix.elements,
        },
      ],
    } as unknown as XRViewerPose;
  }
  const press = (selector: string): void => {
    const button = document.querySelector<HTMLElement>(selector);
    if (!button) throw new Error(`no ${selector}`);
    button.click();
  };

  const phone = {
    /** The clock of the page, epoch ms. */
    now: () => ms,
    wait(forMs: number) {
      ms += forMs;
    },
    frame(pose: XRViewerPose | null) {
      ms += FRAME_MS;
      onXrFrame({ pose, elapsed: ms / 1000 });
    },
    /** Stands 5 m from the mark, `turnDeg` around it, and aims at it. */
    aim(mark: Vector3, turnDeg = 0, frames = 4) {
      const turn = THREE.MathUtils.degToRad(turnDeg);
      const eye: Vector3 = [
        mark[0] + 5 * Math.sin(turn),
        mark[1],
        mark[2] + 5 * Math.cos(turn),
      ];
      const pose = poseAt(eye, mark);
      for (let i = 0; i < frames; i++) phone.frame(pose);
      return pose;
    },
    shoot(mark: Vector3, turnDeg = 0) {
      const pose = phone.aim(mark, turnDeg);
      press('.ms-shutter');
      phone.frame(pose);
    },
    /** Three shots that agree exactly, so the point sets itself. */
    measure(mark: Vector3) {
      for (const turnDeg of [-30, 0, 30]) phone.shoot(mark, turnDeg);
    },
    press,
    pressCard(label: string) {
      const buttons = document.querySelectorAll<HTMLElement>('.ms-card button');
      const found = [...buttons].find((b) => b.textContent === label);
      if (!found) throw new Error(`no "${label}" on the card`);
      found.click();
    },
    /** What the person reads. */
    text: (name: string): string =>
      document.querySelector(`.ms-${name}`)?.textContent ?? '',
  };
  return phone;
}
