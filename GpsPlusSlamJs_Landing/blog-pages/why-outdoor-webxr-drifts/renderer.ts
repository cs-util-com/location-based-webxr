// Draws the square and what a phone shows of it, with plain WebGL2. The whole
// stage shows the real square, softly out of focus. Inside the phone's outline
// the same picture is sharp, and only there the virtual things exist.

import { cross, STRIDE, unit } from "./mesh";
import { PLINTH_HEIGHT, type Vec2, type Vec3 } from "./places";
import {
  POST_FRAGMENT,
  POST_VERTEX,
  SCENE_FRAGMENT,
  SCENE_VERTEX,
  SHADOW_FRAGMENT,
} from "./shaders";
import type { Mark, View } from "./view";
import { buildWorld, TREES } from "./world";

const NEAR = 0.2;
const FAR = 140;
const SUN = unit([-0.78, -0.5, 0.86]);

export interface Picture {
  view: View;
  /** The phone's outline, in CSS pixels of the stage. */
  phone: { x: number; y: number; w: number; h: number; turn: number };
  /** The smear of a jolt, 0 to 1. */
  blur: number;
  /** The jump of everything virtual. */
  slip: Vec2;
  /** The sculpture: x, y, turn, size. */
  sculpture: readonly [number, number, number, number];
  marks: readonly Mark[];
}

export type Render = (
  size: { w: number; h: number; ratio: number },
  picture: Picture,
) => void;

/**
 * Looks level along the yaw; the horizon and the centre are set in pixels, so
 * upright edges stay upright. Column-major.
 */
function viewMatrix(v: View, w: number, h: number): Float32Array {
  const ahead: Vec3 = [Math.cos(v.yaw), Math.sin(v.yaw), 0];
  const right: Vec3 = [ahead[1], -ahead[0], 0];
  const row = (a: Vec3) => [
    ...a,
    -(a[0] * v.eye[0] + a[1] * v.eye[1] + a[2] * v.eye[2]),
  ];
  const [r, u, f] = [row(right), row([0, 0, 1]), row(ahead)];
  const a = (FAR + NEAR) / (FAR - NEAR);
  const b = (-2 * FAR * NEAR) / (FAR - NEAR);
  const m = new Float32Array(16);
  for (let i = 0; i < 4; i++) {
    const [ri, ui, fi] = [r[i] ?? 0, u[i] ?? 0, f[i] ?? 0];
    m[i * 4] = (2 * v.f * ri) / w + ((2 * v.cx) / w - 1) * fi;
    m[i * 4 + 1] = (2 * v.f * ui) / h + (1 - (2 * v.cy) / h) * fi;
    m[i * 4 + 2] = a * fi + (i === 3 ? b : 0);
    m[i * 4 + 3] = fi;
  }
  return m;
}

/** The view from the sun onto a square of `half` metres around the plinth. */
function sunMatrix(half: number, depth: number, z0: number): Float32Array {
  const x = unit([-SUN[1], SUN[0], 0]);
  const y = cross(SUN, x);
  return new Float32Array([
    ...[x[0] / half, y[0] / half, -SUN[0] / depth, 0],
    ...[x[1] / half, y[1] / half, -SUN[1] / depth, 0],
    ...[x[2] / half, y[2] / half, -SUN[2] / depth, 0],
    ...[0, (-y[2] * z0) / half, (SUN[2] * z0) / depth, 1],
  ]);
}

interface Program {
  program: WebGLProgram;
  /** The address of a uniform; null for one the compiler removed. */
  at: (name: string) => WebGLUniformLocation | null;
}

function startProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): WebGLProgram {
  const program = gl.createProgram();
  const sources: [number, string][] = [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ];
  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    if (shader) {
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
  }
  gl.linkProgram(program);
  return program;
}

/**
 * Compiling can take a while; where the browser can do it on the side, the
 * page stays usable meanwhile.
 */
async function finishProgram(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): Promise<Program> {
  const side = gl.getExtension("KHR_parallel_shader_compile");
  while (side && !gl.getProgramParameter(program, side.COMPLETION_STATUS_KHR)) {
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const reason = gl.getProgramInfoLog(program);
    throw new Error(reason || "The scene cannot be drawn.");
  }
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    at: (name) => {
      let place = places.get(name);
      if (place === undefined) {
        place = gl.getUniformLocation(program, name);
        places.set(name, place);
      }
      return place;
    },
  };
}

interface Shape {
  vao: WebGLVertexArrayObject;
  count: number;
}

function upload(gl: WebGL2RenderingContext, vertices: number[]): Shape {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  for (let i = 0; i < 4; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, STRIDE * 4, i * 12);
  }
  return { vao, count: vertices.length / STRIDE };
}

interface ShadowMap {
  texture: WebGLTexture;
  matrix: Float32Array;
  fill: (paint: () => void) => void;
}

function createShadowMap(
  gl: WebGL2RenderingContext,
  size: number,
  matrix: Float32Array,
): ShadowMap {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_COMPARE_MODE,
    gl.COMPARE_REF_TO_TEXTURE,
  );
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.DEPTH_ATTACHMENT,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  gl.drawBuffers([gl.NONE]);
  return {
    texture,
    matrix,
    fill(paint) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.viewport(0, 0, size, size);
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      paint();
    },
  };
}

/** A smoothed picture of the size of the canvas, and its copy as a texture. */
function createTarget(gl: WebGL2RenderingContext) {
  const drawn = gl.createFramebuffer();
  const copied = gl.createFramebuffer();
  const samples = Math.min(4, Number(gl.getParameter(gl.MAX_SAMPLES)));
  let buffers: WebGLRenderbuffer[] = [];
  let texture: WebGLTexture | null = null;
  let [width, height] = [0, 0];

  const attach = (format: number, attachment: number) => {
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      samples,
      format,
      width,
      height,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      attachment,
      gl.RENDERBUFFER,
      buffer,
    );
    return buffer;
  };
  return {
    resize(w: number, h: number) {
      if (w === width && h === height) {
        return;
      }
      [width, height] = [w, h];
      gl.canvas.width = w;
      gl.canvas.height = h;
      buffers.forEach((buffer) => gl.deleteRenderbuffer(buffer));
      gl.deleteTexture(texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, drawn);
      buffers = [
        attach(gl.RGBA8, gl.COLOR_ATTACHMENT0),
        attach(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT),
      ];
      texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 6, gl.RGBA8, w, h);
      const settings: [number, number][] = [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ];
      for (const [name, value] of settings) {
        gl.texParameteri(gl.TEXTURE_2D, name, value);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, copied);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        texture,
        0,
      );
    },
    begin() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, drawn);
      gl.viewport(0, 0, width, height);
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0.95, 0.96, 0.97, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    /** Leaves the finished picture, with its smaller copies, bound. */
    finish() {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawn);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copied);
      gl.blitFramebuffer(
        0,
        0,
        width,
        height,
        0,
        0,
        width,
        height,
        gl.COLOR_BUFFER_BIT,
        gl.NEAREST,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.disable(gl.DEPTH_TEST);
    },
  };
}

/**
 * @returns the draw function, or null where there is no WebGL2
 * @throws {Error} (as a rejection) when the shaders do not compile
 */
export async function createRenderer(
  canvas: HTMLCanvasElement,
): Promise<Render | null> {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    powerPreference: "high-performance",
  });
  if (!gl) {
    return null;
  }
  // All three are started before the first is waited for.
  const started = [
    startProgram(gl, SCENE_VERTEX, SCENE_FRAGMENT),
    startProgram(gl, SCENE_VERTEX, SHADOW_FRAGMENT),
    startProgram(gl, POST_VERTEX, POST_FRAGMENT),
  ] as const;
  const scene = await finishProgram(gl, started[0]);
  const depthOnly = await finishProgram(gl, started[1]);
  const post = await finishProgram(gl, started[2]);

  const world = buildWorld();
  const shapes = {
    near: upload(gl, world.near.vertices),
    far: upload(gl, world.far.vertices),
    sky: upload(gl, world.sky.vertices),
    crown: upload(gl, world.crown.vertices),
    sculpture: upload(gl, world.sculpture.vertices),
    dropped: upload(gl, world.dropped.vertices),
    line: upload(gl, world.line.vertices),
    ring: upload(gl, world.ring.vertices),
    dot: upload(gl, world.dot.vertices),
  };
  const empty = gl.createVertexArray();

  const draw = (
    { at }: Program,
    shape: Shape,
    [x, y, z]: Vec3 = [0, 0, 0],
    turn = 0,
    size: Vec3 = [1, 1, 1],
  ) => {
    gl.uniform4f(at("T"), x, y, z, turn);
    gl.uniform3f(at("Z"), ...size);
    gl.bindVertexArray(shape.vao);
    gl.drawArrays(gl.TRIANGLES, 0, shape.count);
  };
  const drawStanding = (program: Program) => {
    draw(program, shapes.near);
    for (const [x, y, k, turn] of TREES) {
      draw(program, shapes.crown, [x, y, 0], turn, [k, k, k]);
    }
  };
  const drawVirtual = (program: Program, { slip, sculpture }: Picture) => {
    draw(program, shapes.dropped, [...slip, 0]);
    const [x, y, turn, k] = sculpture;
    if (k > 0.01) {
      const place: Vec3 = [x, y, PLINTH_HEIGHT];
      draw(program, shapes.sculpture, place, turn, [k, k, k]);
    }
  };
  const drawMark = ({ from, to, z, color, size, ring }: Mark) => {
    const thick = size * 0.034;
    if (thick < 0.002) {
      return;
    }
    gl.uniform4f(scene.at("plain"), ...color, 1);
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(dx, dy);
    if (length > 0.02) {
      const turn = Math.atan2(dy, dx);
      draw(scene, shapes.line, [...from, z], turn, [length, thick, 0.012]);
    }
    if (ring > 0) {
      draw(scene, shapes.ring, [...from, z + 0.006], 0, [ring, ring, 1]);
    } else {
      draw(scene, shapes.dot, [...from, z], 0, [size, size, 1]);
    }
  };

  // The square's own shadows are drawn once, the virtual ones when they move.
  const real = createShadowMap(gl, 2048, sunMatrix(15, 40, 1));
  const virtual = createShadowMap(gl, 1024, sunMatrix(4.6, 12, 0.8));
  const cast = (map: ShadowMap, paint: () => void) =>
    map.fill(() => {
      gl.useProgram(depthOnly.program);
      gl.uniformMatrix4fv(depthOnly.at("VP"), false, map.matrix);
      paint();
    });
  cast(real, () => drawStanding(depthOnly));

  const target = createTarget(gl);
  let shadowKey = "";

  return ({ w, h, ratio }, picture) => {
    const [pw, ph] = [Math.round(w * ratio), Math.round(h * ratio)];
    target.resize(pw, ph);
    const key = [...picture.slip, ...picture.sculpture]
      .map((value) => value.toFixed(4))
      .join();
    if (key !== shadowKey) {
      shadowKey = key;
      cast(virtual, () => drawVirtual(depthOnly, picture));
    }
    const { phone, view } = picture;
    const rect = [
      (phone.x + phone.w / 2) * ratio,
      (h - phone.y - phone.h / 2) * ratio,
      (phone.w / 2) * ratio,
      (phone.h / 2) * ratio,
    ];
    const rim = [view.r * ratio, -phone.turn, picture.blur];

    target.begin();
    gl.useProgram(scene.program);
    gl.uniformMatrix4fv(scene.at("VP"), false, viewMatrix(view, w, h));
    gl.uniform3f(scene.at("sun"), ...SUN);
    gl.uniform3f(scene.at("eye"), ...view.eye);
    gl.uniform4fv(scene.at("rect"), rect);
    gl.uniform3fv(scene.at("rim"), rim);
    [real, virtual].forEach((map, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, map.texture);
      gl.uniform1i(scene.at(`S${i}`), i);
      gl.uniformMatrix4fv(scene.at(`V${i}`), false, map.matrix);
    });
    gl.uniform4f(scene.at("plain"), 0, 0, 0, 0);
    gl.uniform1f(scene.at("virt"), 1);
    drawVirtual(scene, picture);
    gl.uniform1f(scene.at("virt"), 0);
    drawStanding(scene);
    draw(scene, shapes.far);
    draw(scene, shapes.sky);
    gl.uniform1f(scene.at("virt"), 1);
    picture.marks.forEach(drawMark);

    target.finish();
    gl.useProgram(post.program);
    gl.uniform1i(post.at("C"), 0);
    gl.uniform2f(post.at("wh"), pw, ph);
    gl.uniform4fv(post.at("rect"), rect);
    gl.uniform3fv(post.at("rim"), rim);
    const px = ratio * Math.min(1.6, Math.max(0.8, h / 560));
    gl.uniform1f(post.at("px"), px);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
