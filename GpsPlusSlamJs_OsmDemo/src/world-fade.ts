/**
 * The cross-fade at the switch between the city and the globe: the last
 * picture of the old view, copied from the canvas, drawn over the new
 * view's frames with an opacity going from 1 to 0, then freed.
 *
 * @see world-fade.ts.md
 */
import {
  FramebufferTexture,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  type WebGLRenderer,
} from "three";

export const WORLD_FADE = Object.freeze({
  /**
   * The fade's time, ms. Tried at 250, 400 and 600 ms on the way out and
   * back (see world-fade.ts.md): the camera moves under the kept picture,
   * so every length shows its buildings twice for a moment; 400 and 600
   * kept that double picture through several frames, 250 shows it least
   * and still softens the change of sky and haze.
   */
  durationMs: 250,
});

export interface WorldFade {
  /** Builds the picture's program for the canvas, without drawing. */
  prepare(): void;
  /** Copies the canvas's picture now; kept until a fade uses it. */
  keep(): void;
  /** Starts the fade of the kept picture; false when none is kept. */
  start(atMs: number): boolean;
  /** Draws the kept picture over the canvas; false once the fade ended. */
  draw(atMs: number): boolean;
  fading(): boolean;
  /** Frees the picture and the material. */
  dispose(): void;
}

/** The part of a `WebGLRenderer` the fade uses (a fake in unit tests). */
type FadeRenderer = Pick<
  WebGLRenderer,
  | "autoClear"
  | "getRenderTarget"
  | "setRenderTarget"
  | "getDrawingBufferSize"
  | "copyFramebufferToTexture"
  | "render"
  | "compile"
>;

// The canvas holds the output colours already (tone mapped, encoded), so
// the picture is drawn back as it is: no tone mapping, no colour space.
const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform sampler2D uPicture;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uPicture, vUv).rgb, uOpacity);
}`;

export function createWorldFade(
  renderer: FadeRenderer,
  durationMs: number = WORLD_FADE.durationMs,
): WorldFade {
  const size = new Vector2();
  let picture: FramebufferTexture | undefined;
  let startMs: number | undefined;
  const material = new ShaderMaterial({
    name: "world-fade",
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { uPicture: { value: null }, uOpacity: { value: 1 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new Mesh(new PlaneGeometry(1, 1), material);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const free = () => {
    picture?.dispose();
    picture = undefined;
    startMs = undefined;
    material.uniforms["uPicture"]!.value = null;
  };

  return {
    prepare() {
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(null);
      try {
        renderer.compile(scene, camera);
      } finally {
        renderer.setRenderTarget(target);
      }
    },
    keep() {
      renderer.getDrawingBufferSize(size);
      if (
        picture !== undefined &&
        (picture.image.width !== size.x || picture.image.height !== size.y)
      ) {
        free();
      }
      picture ??= new FramebufferTexture(size.x, size.y);
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(null);
      renderer.copyFramebufferToTexture(picture);
      renderer.setRenderTarget(target);
    },
    start(atMs) {
      if (picture === undefined) return false;
      startMs = atMs;
      material.uniforms["uPicture"]!.value = picture;
      return true;
    },
    draw(atMs) {
      if (picture === undefined || startMs === undefined) return false;
      const t = (atMs - startMs) / durationMs;
      if (t >= 1) {
        free();
        return false;
      }
      material.uniforms["uOpacity"]!.value = 1 - Math.max(0, t);
      const { autoClear } = renderer;
      const target = renderer.getRenderTarget();
      renderer.autoClear = false;
      renderer.setRenderTarget(null);
      try {
        renderer.render(scene, camera);
      } finally {
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(target);
      }
      return true;
    },
    fading: () => startMs !== undefined,
    dispose() {
      free();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
