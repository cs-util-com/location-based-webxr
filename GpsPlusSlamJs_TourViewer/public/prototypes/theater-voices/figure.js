// The cast on its little stage: all three before a recording, then the chosen
// one, whose mouth follows the recording's loudness.
import * as THREE from "three";

import { createCast } from "../theater-flow-shared/cast.js";
import { CHARACTERS, createTake, LEVEL_HZ } from "../theater-flow-shared/fake-takes.js";

/** A recording's levels never reach this far; beyond them all are silent. */
const LONG_S = 60;
const SILENT = new Array(LONG_S * LEVEL_HZ + 1).fill(0);
/** Where each stands when all are shown; the squirrel is nearer, being small. */
const TOGETHER = {
  king: { x: -0.44, z: 0, yaw: Math.PI - 0.25 },
  jester: { x: 0.44, z: 0, yaw: Math.PI + 0.25 },
  squirrel: { x: 0, z: 0.9, yaw: Math.PI },
};

/** Loudness of the recording as the cast reads it: 0 to 1, a few a second. */
export function levelsOf({ samples, rate }) {
  const step = rate / LEVEL_HZ;
  const loud = [];
  for (let from = 0; from < samples.length; from += step) {
    let sum = 0;
    const to = Math.min(samples.length, Math.floor(from + step));
    for (let n = Math.floor(from); n < to; n++) sum += samples[n] ** 2;
    loud.push(Math.sqrt(sum / step));
  }
  const strong = [...loud].sort((a, b) => a - b)[Math.floor(0.9 * (loud.length - 1))] || 1;
  return SILENT.map((_, i) => Math.min(1, (loud[i] ?? 0) / strong));
}

/** @returns {{ show(character: string | null, levels: number[] | null, timeS: number, dt: number): void }}
 *   `character` null shows all three */
export function mountFigure(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 30);
  const cast = createCast(scene);
  cast.prepare(Object.keys(CHARACTERS));
  const takes = new Map();
  const takeOf = (character, alone) => {
    const key = `${character}/${alone}`;
    if (!takes.has(key)) {
      const place = alone ? { x: 0, z: 0, yaw: Math.PI } : TOGETHER[character];
      takes.set(key, { ...createTake({ character, lengthS: 1, place }), lengthS: LONG_S, motion: "lean" });
    }
    return takes.get(key);
  };
  return {
    show(character, levels, timeS, dt) {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (w === 0 || h === 0) return;
      const dots = Math.min(2, devicePixelRatio);
      if (canvas.width !== Math.round(w * dots) || canvas.height !== Math.round(h * dots)) {
        renderer.setPixelRatio(dots);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
      }
      const tall = character ? CHARACTERS[character].sizeM : 1.75;
      const far = (tall * 1.2) / 2 / Math.tan((camera.fov * Math.PI) / 360);
      camera.position.set(0, tall * 0.62, far + (character ? 0 : 0.4));
      camera.lookAt(0, tall * (character ? 0.5 : 0.46), 0);
      camera.updateProjectionMatrix();
      const shown = character ? [character] : Object.keys(CHARACTERS);
      cast.show(
        shown.map((c) => ({ ...takeOf(c, character !== null), levels: levels ?? SILENT })),
        timeS % LONG_S,
        dt,
        camera.position,
      );
      renderer.render(scene, camera);
    },
  };
}
