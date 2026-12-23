/**
 * The live picture: one canvas, one three.js scene, one stretch at a time,
 * drawn by Spark. It draws only when it is told to or when Spark has a new
 * order of the splats, so a print nobody moves costs nothing.
 */

/** At most this many pixels are drawn, whatever the screen has. */
const MOST_PIXELS = 1_600_000;
/** How long the first picture may take before the page says so. */
const FIRST_PICTURE_MS = 60_000;

export function hasWebGl2() {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl !== null;
}

/**
 * @param canvas a fresh canvas
 * @param onDirty Spark has something new to draw: ask for a frame
 * @param onLost the graphics context went away
 */
export async function createLive(canvas, { onDirty, onLost, density = null }) {
  const [THREE, { SparkRenderer, SplatMesh }] = await Promise.all([
    import("three"),
    import("@sparkjsdev/spark"),
  ]);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
  renderer.setClearColor(0x000000, 0);
  let gone = false;
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    if (gone) return;
    gone = true;
    onLost();
  });
  const scene = new THREE.Scene();
  const spark = new SparkRenderer({ renderer, onDirty: () => !gone && onDirty() });
  scene.add(spark);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 2000);
  let mesh = null;
  let size = { w: 0, h: 0 };

  const draw = () => {
    if (!gone && size.w > 0) renderer.render(scene, camera);
  };

  /** Whether the last frame holds any picture; read right after drawing. */
  const isEmpty = () => {
    const gl = renderer.getContext();
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const px = new Uint8Array(4 * w);
    for (const y of [0.25, 0.4, 0.5, 0.6]) {
      gl.readPixels(0, Math.floor(h * y), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let i = 3; i < px.length; i += 16) if (px[i] > 40) return false;
    }
    return true;
  };

  return {
    draw,
    resize(w, h) {
      if (gone || w < 1 || h < 1) return;
      size = { w, h };
      const ratio = density ?? Math.min(devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / (w * h)));
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
    },
    /** `eye` shifts the head behind the paper without moving the paper. */
    aim(pose, fov, eye) {
      camera.fov = fov;
      camera.aspect = size.w / size.h;
      camera.updateProjectionMatrix();
      const m = camera.projectionMatrix.elements;
      m[8] -= (m[0] * eye.x) / eye.paper;
      m[9] -= (m[5] * eye.y) / eye.paper;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.position.set(...[0, 1, 2].map((k) => pose.p[k] + pose.r[k] * eye.x + pose.u[k] * eye.y));
      camera.quaternion.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(
          new THREE.Vector3(...pose.r),
          new THREE.Vector3(...pose.u),
          new THREE.Vector3(...pose.f).negate(),
        ),
      );
      camera.updateMatrixWorld();
    },
    /** Puts another splat in place of the current one; settles once its
     *  first real picture has been drawn. */
    async load(bytes, stale) {
      this.clear();
      mesh = new SplatMesh({ fileBytes: new Uint8Array(bytes), fileType: "ply" });
      const mine = mesh;
      scene.add(mine);
      await mine.initialized;
      const until = performance.now() + FIRST_PICTURE_MS;
      let good = 0;
      while (good < 3) {
        await new Promise((go) => requestAnimationFrame(go));
        if (gone || stale()) return false;
        if (performance.now() > until) throw new Error("no picture appeared");
        draw();
        good = !spark.sorting && !spark.sortDirty && !isEmpty() ? good + 1 : 0;
      }
      return true;
    },
    clear() {
      if (mesh === null) return;
      scene.remove(mesh);
      mesh.dispose();
      mesh = null;
    },
    loseContext: () => renderer.forceContextLoss(),
    dispose() {
      gone = true;
      this.clear();
      spark.dispose();
      renderer.dispose();
    },
  };
}
