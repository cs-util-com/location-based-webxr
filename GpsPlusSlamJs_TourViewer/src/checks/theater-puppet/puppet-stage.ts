/**
 * What is seen in the room: the figure, the mesh around it, and soft dots
 * where nothing is known of the room yet.
 *
 * Sidecar: `puppet-stage.ts.md`.
 */

import * as THREE from "three";
import type { Character } from "../../theater/characters";
import type { StageColours } from "../../theater/stage-colours";
import { createTheaterFigure } from "../../theater/theater-figure";
import { placedOf } from "./puppet-pose";
import type { PuppetState } from "../../theater/puppet-walk";
import type { Point, Room, Triangles } from "../../theater/room-mesh";

export interface PuppetStage {
  /** Everything it draws, in the coordinates of the room, y upwards. */
  readonly object: THREE.Group;
  /** The mesh of the room from now on. */
  showRoom(triangles: Triangles, room: Room): void;
  /** Whether the lines of the mesh and the dots are seen. It hides what is
   *  behind it either way. */
  showNet(isShown: boolean): void;
  /** The figure in a frame, for a viewer at `viewer`; `null`: nobody. */
  frame(state: PuppetState | null, dt: number, viewer: THREE.Vector3): void;
  /** A knob at the hand and a string to the figure; `null`: neither. */
  showHand(hand: Point | null): void;
  /** The next frame is another moment. */
  jump(): void;
}

const NET = {
  /** Width of a line in CSS pixels. */
  linePx: 1.2,
  /** How much of a line and of a face is seen, far from the figure and right
   *  at it. */
  line: { far: 0.16, near: 0.85 },
  face: { far: 0.02, near: 0.16 },
  /** How far around the figure it is stronger, metres. */
  aroundM: 0.55,
  /** From where on nothing is seen, metres from the viewer. */
  endsM: 5,
} as const;

const DOTS = {
  apartM: 0.09,
  aroundM: 0.6,
  radiusM: 0.007,
  opacity: 0.55,
  liftM: 0.004,
  /** Smaller ones would only be specks. */
  least: 0.4,
} as const;
/** What is no further above the figure's ground is known ground too. */
const KNOWN_ABOVE_M = 0.1;

const HAND = { knobM: 0.018, stringM: 0.0025, opacity: 0.8 } as const;

const VERTEX = /* glsl */ `
attribute vec3 corner;
varying vec3 vCorner;
varying vec3 vAt;
varying float vFar;
void main() {
  vCorner = corner;
  vAt = position;
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  vFar = length(seen.xyz);
  gl_Position = projectionMatrix * seen;
}`;
const FRAGMENT = /* glsl */ `
uniform vec3 figure;
uniform vec3 plain;
uniform vec3 strong;
uniform float line;
varying vec3 vCorner;
varying vec3 vAt;
varying float vFar;
void main() {
  vec3 px = fwidth(vCorner);
  vec3 edge = smoothstep(vec3(0.0), px * line, vCorner);
  float onLine = 1.0 - min(edge.x, min(edge.y, edge.z));
  float near = 1.0 - smoothstep(0.08, ${NET.aroundM.toFixed(2)}, distance(vAt, figure));
  float lineSeen = mix(${NET.line.far}, ${NET.line.near}, near);
  float faceSeen = mix(${NET.face.far}, ${NET.face.near}, near);
  float seen = mix(faceSeen, lineSeen, onLine);
  seen *= 1.0 - smoothstep(${(0.6 * NET.endsM).toFixed(1)}, ${NET.endsM.toFixed(1)}, vFar);
  gl_FragColor = vec4(mix(plain, strong, near), seen);
  #include <colorspace_fragment>
}`;

/** Each triangle with corners of its own, so that each side can be drawn. */
function netGeometry({ positions, indices }: Triangles): THREE.BufferGeometry {
  const at = new Float32Array(3 * indices.length);
  const corner = new Float32Array(3 * indices.length);
  for (let i = 0; i < indices.length; i++) {
    for (let k = 0; k < 3; k++) at[3 * i + k] = positions[3 * indices[i]! + k]!;
    corner[3 * i + (i % 3)] = 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
  geometry.setAttribute("corner", new THREE.BufferAttribute(corner, 3));
  return geometry;
}

export function createPuppetStage(
  { size, paint }: Character,
  colours: Pick<StageColours, "stage" | "pin">,
  pixelRatio: number,
): PuppetStage {
  const object = new THREE.Group();
  object.name = "puppet stage";
  const figure = createTheaterFigure(paint(), size);
  figure.object.visible = false;

  const at = new THREE.Vector3(0, -1000, 0);
  const net = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        figure: { value: at },
        plain: { value: new THREE.Color(colours.stage) },
        strong: { value: new THREE.Color(colours.pin) },
        line: { value: NET.linePx * pixelRatio },
      },
      ...{ transparent: true, depthWrite: false },
    }),
  );
  net.name = "net";
  // A bit behind itself: what stands on it must not sink into it.
  const hider = new THREE.Mesh(
    net.geometry,
    new THREE.MeshBasicMaterial({
      ...{ colorWrite: false, polygonOffset: true },
      ...{ polygonOffsetFactor: 2, polygonOffsetUnits: 8 },
    }),
  );
  hider.name = "hider";
  hider.renderOrder = -1;
  for (const mesh of [net, hider]) mesh.frustumCulled = false;

  const across = 2 * Math.ceil(DOTS.aroundM / DOTS.apartM) + 1;
  const dots = new THREE.InstancedMesh(
    new THREE.CircleGeometry(DOTS.radiusM, 12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      ...{ color: colours.stage, transparent: true },
      ...{ opacity: DOTS.opacity, depthWrite: false },
    }),
    across * across,
  );
  dots.name = "unknown";
  dots.count = 0;
  dots.frustumCulled = false;

  const plain = new THREE.MeshBasicMaterial({
    ...{ color: colours.stage, transparent: true, opacity: HAND.opacity },
  });
  const knob = new THREE.Mesh(new THREE.SphereGeometry(HAND.knobM), plain);
  // One metre upwards, to be stretched.
  const string = new THREE.Mesh(
    new THREE.CylinderGeometry(HAND.stringM, HAND.stringM, 1, 6).translate(
      ...([0, 0.5, 0] as const),
    ),
    plain,
  );
  knob.visible = string.visible = false;
  object.add(hider, net, dots, figure.object, knob, string);

  let room: Room | null = null;
  /** For which place the dots are. */
  let dotted = "";
  let head: THREE.Vector3 | null = null;

  function showDots({ feet: [x, y, z], groundY }: PuppetState): void {
    if (room === null) return;
    const heightY = groundY ?? y;
    const [p, q] = [x, z].map((v) => Math.round(v / DOTS.apartM)) as [
      number,
      number,
    ];
    const key = `${p},${q},${heightY.toFixed(3)}`;
    if (key === dotted) return;
    dotted = key;
    const reach = (across - 1) / 2;
    const place = new THREE.Matrix4();
    let count = 0;
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const far = (Math.hypot(i, j) * DOTS.apartM) / DOTS.aroundM;
        if (far >= 1) continue;
        const [dx, dz] = [(p + i) * DOTS.apartM, (q + j) * DOTS.apartM];
        if (room.topAt(dx, dz, heightY + KNOWN_ABOVE_M) !== null) continue;
        // Smaller towards the edge.
        const wide = 1 - far * far;
        if (wide < DOTS.least) continue;
        place.makeScale(wide, 1, wide);
        place.setPosition(dx, heightY + DOTS.liftM, dz);
        dots.setMatrixAt(count++, place);
      }
    }
    dots.count = count;
    dots.instanceMatrix.needsUpdate = true;
  }

  return {
    object,
    showRoom(triangles, next) {
      net.geometry.dispose();
      net.geometry = hider.geometry = netGeometry(triangles);
      room = next;
      dotted = "";
    },
    showNet(isShown) {
      net.visible = dots.visible = isShown;
    },
    frame(state, dt, viewer) {
      figure.object.visible = state !== null;
      if (state === null) return;
      at.set(...state.feet);
      head = at.clone();
      head.y += size.sizeM * (1 - 0.4 * state.squash);
      figure.update(placedOf(state, size), dt, "idle", viewer);
      showDots(state);
    },
    showHand(hand) {
      knob.visible = string.visible = hand !== null && head !== null;
      if (hand === null || head === null) return;
      knob.position.set(...hand);
      const way = knob.position.clone().sub(head);
      string.position.copy(head);
      string.scale.y = Math.max(1e-3, way.length());
      string.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        way.normalize(),
      );
    },
    jump: () => figure.jump(),
  };
}
