/**
 * The splat viewer's picture: three.js, the splat layer, a quiet sky with a
 * level horizon, and the walked line that shows when the view has risen. It
 * knows none of the walk's rules; it is told what to show.
 *
 * @see viewer-stage.ts.md
 */

import type { Vector3 as Triple } from "gps-plus-slam-app-framework/core";
import { readBrowserDevice } from "gps-plus-slam-app-framework/utils/perf-device";
import {
  BackSide,
  CatmullRomCurve3,
  Color,
  type Material,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

import {
  createSplatLayer,
  type SplatLayer,
} from "../splat-view/splat-layer.js";
import { viewFromAbove } from "./view-from-above.js";
import type { PathPose } from "./walk-path.js";

/** One part of the walk as it is drawn on the ground. */
export interface GroundLine {
  readonly points: readonly Triple[];
  readonly colour: string;
  /** Not in the file: drawn as beads. */
  readonly dashed: boolean;
}

export interface StageColours {
  readonly skyHigh: string;
  readonly skyLow: string;
  readonly skyGround: string;
  readonly accent: string;
}

export interface ViewerStage {
  readonly layer: SplatLayer;
  /** The name WebGL gives the graphics card, for the log. */
  readonly graphics: string;
  /** The picture's size in the pixels that are drawn. */
  drawnSize(): { readonly width: number; readonly height: number };
  /** Fits the picture to its element; also when that was resized. */
  resize(): void;
  /** The narrower angle of view, radians. */
  narrowFov(): number;
  /** The tangents of half the angles of view, to the side and up. */
  halfView(): { readonly side: number; readonly up: number };
  paint(lines: readonly GroundLine[], colours: StageColours): void;
  /** The view from above that holds all the points. */
  above(points: readonly Triple[]): PathPose;
  /** Draws once. `lift` shows the line, `person` where on it one stands. */
  draw(view: PathPose, lift: number, person: Triple): void;
  dispose(): void;
}

const SKY = `
  varying vec3 way;
  void main() {
    way = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position.z = gl_Position.w * 0.9999;
  }`;
const SKY_COLOUR = `
  varying vec3 way;
  uniform vec3 high, low, ground;
  void main() {
    float h = normalize(way).y;
    vec3 c = h > 0.0
      ? mix(low, high, smoothstep(0.0, 0.55, h))
      : mix(low, ground, smoothstep(0.0, 0.12, -h));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

/** How far below the camera's line the ground line is drawn, metres. */
const LINE_BELOW_M = 1.2;

/** How far the camera sees on the walk, metres. It is only more over a walk
 *  too long for that, once the view has risen: near things keep their depth
 *  apart. */
const FAR_M = 2000;

/** Whether the browser can draw at all. */
export function hasWebGl2(doc: Document): boolean {
  const gl = doc.createElement("canvas").getContext("webgl2");
  // Given back at once: a phone keeps few of them.
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl !== null;
}

export interface StageOptions {
  readonly pixelRatio: number;
  /** A new picture is worth drawing. */
  readonly onChange: () => void;
  /** The device took the graphics memory back. */
  readonly onLost: () => void;
}

/** Throws where WebGL 2 is missing. */
export function createStage(
  host: HTMLElement,
  { pixelRatio, onChange, onLost }: StageOptions,
): ViewerStage {
  const renderer = new WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(pixelRatio);
  const canvas = renderer.domElement;
  let disposed = false;
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    if (!disposed) onLost();
  });
  host.append(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.05, FAR_M);
  camera.rotation.order = "YXZ";
  const layer = createSplatLayer({ renderer, onChange });
  scene.add(layer.group);

  const skyColours = {
    high: { value: new Color() },
    low: { value: new Color() },
    ground: { value: new Color() },
  };
  const sky = new Mesh(
    new SphereGeometry(1, 24, 16),
    new ShaderMaterial({
      vertexShader: SKY,
      fragmentShader: SKY_COLOUR,
      side: BackSide,
      depthWrite: false,
      uniforms: skyColours,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  let risenFarM = FAR_M;

  const walk = new Group();
  const person = new Group();
  walk.visible = false;
  scene.add(walk, person);

  /** On top of the splats, and clear until the view has risen. */
  const flat = (colour: string): MeshBasicMaterial =>
    new MeshBasicMaterial({
      color: colour,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
  const clear = (group: Group): void => {
    for (const child of group.children) {
      if (!(child instanceof Mesh)) continue;
      const mesh = child as Mesh;
      mesh.geometry.dispose();
      (mesh.material as Material).dispose();
    }
    group.clear();
  };
  const ball = (radius: number, colour: string, order: number): Mesh => {
    const mesh = new Mesh(new SphereGeometry(radius, 20, 14), flat(colour));
    mesh.renderOrder = order;
    return mesh;
  };

  return {
    layer,
    graphics:
      readBrowserDevice(null, renderer.getContext()).gpuRenderer ?? "unknown",
    drawnSize: () => {
      const { width, height } = renderer.getDrawingBufferSize(new Vector2());
      return { width, height };
    },
    resize: () => {
      const { clientWidth: w, clientHeight: h } = host;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      // The photos were upright: a tall screen may see as much height as
      // they did, a wide one must not stretch at its sides.
      camera.fov = w < h ? 72 : 56;
      camera.updateProjectionMatrix();
    },
    narrowFov: () => {
      const tall = (camera.fov * Math.PI) / 180;
      return Math.min(tall, 2 * Math.atan(Math.tan(tall / 2) * camera.aspect));
    },
    halfView: () => {
      const up = Math.tan((camera.fov * Math.PI) / 360);
      return { side: up * camera.aspect, up };
    },
    paint: (lines, colours) => {
      skyColours.high.value.set(colours.skyHigh);
      skyColours.low.value.set(colours.skyLow);
      skyColours.ground.value.set(colours.skyGround);
      clear(walk);
      clear(person);
      for (const { points, colour, dashed } of lines) {
        const way = points.map(
          ([x, y, z]) => new Vector3(x, y - LINE_BELOW_M, z),
        );
        if (way.length < 2) continue;
        const curve = new CatmullRomCurve3(way);
        if (!dashed) {
          const tube = new Mesh(
            new TubeGeometry(curve, Math.min(400, way.length * 4), 0.24, 6),
            flat(colour),
          );
          tube.renderOrder = 10;
          walk.add(tube);
          continue;
        }
        for (let i = 0; i <= 12; i++) {
          const bead = ball(0.22, colour, 10);
          bead.position.copy(curve.getPoint(i / 12));
          walk.add(bead);
        }
      }
      person.add(ball(1, "#ffffff", 11), ball(0.78, colours.accent, 12));
    },
    above: (points) => {
      const low = points.map(([x, y, z]): Triple => [x, y - LINE_BELOW_M, z]);
      const { pose, seesM } = viewFromAbove(low, {
        ...{ fov: camera.fov, aspect: camera.aspect },
        // In a tall picture the button and the words stand above the line.
        floor: host.clientHeight < 500 ? -0.15 : -0.3,
      });
      risenFarM = Math.max(FAR_M, seesM);
      return pose;
    },
    draw: ({ position, yaw, pitch }, lift, [x, y, z]) => {
      camera.position.set(...position);
      camera.rotation.set(pitch, yaw, 0);
      const far = lift > 0 ? risenFarM : FAR_M;
      if (camera.far !== far) {
        camera.far = far;
        camera.updateProjectionMatrix();
      }
      const shown = Math.min(1, Math.max(0, (lift - 0.12) * 2.5));
      walk.visible = shown > 0;
      person.visible = shown > 0;
      if (shown > 0) {
        for (const part of walk.children) {
          ((part as Mesh).material as Material).opacity = shown;
        }
        person.position.set(x, y - 1, z);
        person.scale.setScalar(
          camera.position.distanceTo(person.position) * 0.014 * shown,
        );
      }
      renderer.render(scene, camera);
    },
    dispose: () => {
      disposed = true;
      layer.dispose();
      clear(walk);
      clear(person);
      sky.geometry.dispose();
      sky.material.dispose();
      renderer.dispose();
      // Not left to the garbage collector: a second file opened soon after
      // would be the second context on a phone that has room for one.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
