/**
 * The splat page's picture: three.js, the splat layer and a quiet sky with a
 * level horizon. It knows none of the walk's rules; it is told what to show.
 *
 * @see viewer-stage.ts.md
 */

import { readBrowserDevice } from "gps-plus-slam-app-framework/utils/perf-device";
import {
  BackSide,
  Color,
  Mesh,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  WebGLRenderer,
} from "three";

import {
  createMeasurementMarks,
  type MeasurementMarks,
} from "../splat-view/measurement-marks.js";
import {
  createSplatLayer,
  type SplatLayer,
} from "../splat-view/splat-layer.js";
import type { PathPose } from "./walk-path.js";

export interface StageColours {
  readonly skyHigh: string;
  readonly skyLow: string;
  readonly skyGround: string;
}

export interface ViewerStage {
  readonly layer: SplatLayer;
  /** The measured lines; the stage keeps them at one size on the screen. */
  readonly marks: Omit<MeasurementMarks, "group" | "fit" | "dispose">;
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
  paint(colours: StageColours): void;
  /** Draws once. */
  draw(view: PathPose): void;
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

/** How far the camera sees, metres. */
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
  const marks = createMeasurementMarks();
  scene.add(layer.group, marks.group);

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

  return {
    ...{ layer, marks },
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
      marks.fit((2 * Math.tan((camera.fov * Math.PI) / 360)) / h);
    },
    narrowFov: () => {
      const tall = (camera.fov * Math.PI) / 180;
      return Math.min(tall, 2 * Math.atan(Math.tan(tall / 2) * camera.aspect));
    },
    halfView: () => {
      const up = Math.tan((camera.fov * Math.PI) / 360);
      return { side: up * camera.aspect, up };
    },
    paint: (colours) => {
      skyColours.high.value.set(colours.skyHigh);
      skyColours.low.value.set(colours.skyLow);
      skyColours.ground.value.set(colours.skyGround);
    },
    draw: ({ position, yaw, pitch }) => {
      camera.position.set(...position);
      camera.rotation.set(pitch, yaw, 0);
      renderer.render(scene, camera);
    },
    dispose: () => {
      disposed = true;
      layer.dispose();
      marks.dispose();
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
