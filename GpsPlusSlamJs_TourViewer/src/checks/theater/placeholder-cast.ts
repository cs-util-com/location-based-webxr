/**
 * Stand-ins for the characters that would play while a recording runs: flat
 * cards in front of the person, each with a tone that comes from its place.
 * They only have to cost what real ones cost.
 *
 * Sidecar: `placeholder-cast.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import * as THREE from "three";
import type { ArScene } from "./ar-session";

/** One tone per character, apart enough to be told apart in a recording. */
const TONES_HZ = [620, 760, 930, 1140, 1400] as const;

/** The tones that sound while `count` characters play. */
export function tonesOf(count: number): readonly number[] {
  return TONES_HZ.slice(0, count);
}

const CARDS_PER_CHARACTER = 3;
const DISTANCE_M = 1.8;
export const CARD_WIDTH_M = 0.5;
/** Close enough that all are inside the narrow picture of an upright phone. */
const SPREAD_RAD = 0.1;

/** Where character `i` stands, relative to the person: middle ones first. */
export function placeOf(i: number): THREE.Vector3 {
  const side = i % 2 === 0 ? 1 : -1;
  const angle = side * Math.ceil(i / 2) * SPREAD_RAD;
  return new THREE.Vector3(
    Math.sin(angle) * DISTANCE_M,
    0,
    -Math.cos(angle) * DISTANCE_M,
  );
}

/** Two seconds: the tone for 1.2 s, then a pause. */
function toneBuffer(context: BaseAudioContext, hz: number): AudioBuffer {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, 2 * rate, rate);
  const samples = buffer.getChannelData(0);
  const length = 1.2 * rate;
  const fade = 0.05 * rate;
  for (let i = 0; i < length; i++) {
    const volume = Math.min(1, i / fade, (length - i) / fade);
    samples[i] = 0.4 * volume * Math.sin((2 * Math.PI * hz * i) / rate);
  }
  return buffer;
}

export interface ToneCast {
  /** The first `count` characters sound, the others are silent. */
  sound(count: number): void;
  place(i: number, at: THREE.Vector3): void;
  listenFrom(pose: Pose): void;
  stop(): void;
}

export function createToneCast(context: AudioContext): ToneCast {
  const voices = TONES_HZ.map((hz, i) => {
    const source = context.createBufferSource();
    source.buffer = toneBuffer(context, hz);
    source.loop = true;
    const volume = context.createGain();
    volume.gain.value = 0;
    const panner = context.createPanner();
    panner.panningModel = "HRTF";
    source.connect(volume).connect(panner).connect(context.destination);
    source.start(0, i * 0.3);
    return { source, volume, panner };
  });
  const cast: ToneCast = {
    sound(count) {
      voices.forEach(({ volume }, i) => {
        volume.gain.value = i < count ? 1 : 0;
      });
    },
    place(i, at) {
      const { panner } = voices[i]!;
      panner.positionX.value = at.x;
      panner.positionY.value = at.y;
      panner.positionZ.value = at.z;
    },
    listenFrom({ position, rotation }) {
      const turn = new THREE.Quaternion(...rotation);
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(turn);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(turn);
      const { listener } = context;
      [listener.positionX.value, listener.positionY.value] = position;
      listener.positionZ.value = position[2];
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
      listener.upX.value = up.x;
      listener.upY.value = up.y;
      listener.upZ.value = up.z;
    },
    stop() {
      for (const { source } of voices) source.stop();
    },
  };
  voices.forEach((_, i) => cast.place(i, placeOf(i)));
  return cast;
}

/** A card with a see-through edge, as a cut-out picture has. */
function cardTexture(color: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const draw = canvas.getContext("2d")!;
  draw.fillStyle = color;
  draw.beginPath();
  draw.ellipse(128, 300, 110, 200, 0, 0, 2 * Math.PI);
  draw.arc(128, 90, 80, 0, 2 * Math.PI);
  draw.fill();
  return new THREE.CanvasTexture(canvas);
}

/** The AR scene of one run: the cards, their tones, and the renderer. */
export function createCheckScene(context: AudioContext): ArScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.01, 50);
  const tones = createToneCast(context);

  const characters = TONES_HZ.map((_, i) => {
    const character = new THREE.Group();
    for (let layer = 0; layer < CARDS_PER_CHARACTER; layer++) {
      const card = new THREE.Mesh(
        new THREE.PlaneGeometry(CARD_WIDTH_M, 1),
        new THREE.MeshBasicMaterial({
          map: cardTexture(`hsl(${i * 72} 70% ${45 + layer * 12}%)`),
          transparent: true,
        }),
      );
      card.scale.setScalar(1 - layer * 0.25);
      card.position.z = layer * 0.01;
      character.add(card);
    }
    character.visible = false;
    scene.add(character);
    return character;
  });

  return {
    async start(session, onFrame) {
      await renderer.xr.setSession(session as unknown as XRSession);
      const space = renderer.xr.getReferenceSpace();
      renderer.setAnimationLoop((t, frame) => {
        if (frame !== undefined) onFrame(t, frame, space);
        renderer.render(scene, camera);
      });
    },
    place({ position, rotation }) {
      const head = new THREE.Vector3(...position);
      // Also up and down: they must be drawn wherever the phone points.
      const turn = new THREE.Quaternion(...rotation);
      characters.forEach((character, i) => {
        character.position.copy(placeOf(i)).applyQuaternion(turn).add(head);
        character.lookAt(head);
        tones.place(i, character.position);
      });
    },
    showCharacters(count) {
      characters.forEach((character, i) => (character.visible = i < count));
      tones.sound(count);
    },
    moveListener: (pose) => tones.listenFrom(pose),
    stop() {
      renderer.setAnimationLoop(null);
      tones.stop();
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const { geometry, material } = object as THREE.Mesh<
          THREE.PlaneGeometry,
          THREE.MeshBasicMaterial
        >;
        geometry.dispose();
        material.map?.dispose();
        material.dispose();
      });
      renderer.dispose();
    },
  };
}
