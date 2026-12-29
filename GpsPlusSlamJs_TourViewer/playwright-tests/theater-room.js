// @ts-check
/**
 * A room for the specs of the theater page: WebXR as a phone answers it, with
 * a floor and a table that its hit tests find, and a chair where a spec asks for
 * it. Everything above the browser's own interface is the page's and the
 * framework's real code.
 *
 * Sidecar: `theater-room.js.md`.
 */
import { replaceTheDevice } from "./theater-phone.js";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ x: number, y: number }} Spot */
/** Where the phone is held: metres and degrees. `yaw` is to the left,
 *  `pitch` upwards; with both 0 it looks along -z.
 * @typedef {{ eye: [number, number, number], yaw?: number, pitch?: number }} Held */

/** The table: its middle, half its sides, and how high its top is, metres. */
export const TABLE = { x: 1.1, z: -0.4, halfX: 0.5, halfZ: 0.4, topM: 0.7 };

/** The chair, a block, the same way. */
export const CHAIR = { x: 0.5, z: -1, halfX: 0.3, halfZ: 0.3, topM: 0.45 };

/**
 * The phone of `replaceTheDevice` with a WebXR of its own. `hasChair`: there is
 * one beside the table. `hasDepth`: the phone gives depth to whoever asks.
 *
 * @param {Page} page
 * @param {{ hasChair?: boolean, hasDepth?: boolean }} [room]
 */
export async function openTheRoom(
  page,
  { hasChair = false, hasDepth = false } = {},
) {
  await replaceTheDevice(page);
  const blocks = hasChair ? [TABLE, CHAIR] : [TABLE];
  const given = { blocks, hasDepth };
  await page.addInitScript(({ blocks, hasDepth }) => {
    const device = window["__theaterDevice"];
    delete device.openAr;
    delete device.isArThere;
    /** The scenes that three.js tells of. */
    const scenes = [];
    window["__THREE_DEVTOOLS__"] = new EventTarget();
    window["__THREE_DEVTOOLS__"].addEventListener("observe", (e) => {
      if (e.detail.isScene) scenes.push(e.detail);
    });
    /** A place in the page's scene, whose x is north and whose z is east. */
    window["__inRoom"] = ({ matrixWorld: { elements: m } }) => [
      m[14],
      m[13],
      -m[12],
    ];
    window["__drawn"] = (isPale) => {
      const feet = [];
      for (const scene of scenes) {
        scene.traverseVisible((one) => {
          if (one.name !== "picture") return;
          if (one.material.opacity < 1 !== isPale) return;
          feet.push(window["__inRoom"](one.parent));
        });
      }
      return feet;
    };
    window["__controls"] = () =>
      scenes
        .map((scene) => scene.getObjectByName("figure controls"))
        .find((group) => group !== undefined);
    /** Along the longer side of the picture, as a phone's camera has it. */
    const FOV = (64 * Math.PI) / 180;
    const [NEAR, FAR] = [0.1, 1000];
    let held = { eye: [0, 1.2, 0], yaw: 0, pitch: -40 };
    window["__held"] = () => held;
    window["__hold"] = (next) => (held = { yaw: 0, pitch: 0, ...next });

    // ---- rigid moves, column-major ----
    const RAD = Math.PI / 180;
    const placed = () => {
      const [a, b] = [held.yaw * RAD, held.pitch * RAD];
      const [ca, sa, cb, sb] = [
        Math.cos(a),
        Math.sin(a),
        Math.cos(b),
        Math.sin(b),
      ];
      // Turned about the upright, then up or down.
      return [
        ...[ca, 0, -sa, 0],
        ...[sa * sb, cb, ca * sb, 0],
        ...[sa * cb, -sb, ca * cb, 0],
        ...[...held.eye, 1],
      ];
    };
    const turned = (m, [x, y, z]) =>
      [0, 1, 2].map((i) => m[i] * x + m[i + 4] * y + m[i + 8] * z);
    const moved = (m, p) => turned(m, p).map((v, i) => v + m[12 + i]);
    const inverse = (m) => {
      const back = [0, 1, 2].map(
        (i) =>
          -(m[i * 4] * m[12] + m[i * 4 + 1] * m[13] + m[i * 4 + 2] * m[14]),
      );
      return [
        ...[m[0], m[4], m[8], 0],
        ...[m[1], m[5], m[9], 0],
        ...[m[2], m[6], m[10], 0],
        ...[...back, 1],
      ];
    };
    const transformOf = (m) => {
      const [a, b] = [(held.yaw * RAD) / 2, (held.pitch * RAD) / 2];
      const q = [
        Math.cos(a) * Math.sin(b),
        Math.sin(a) * Math.cos(b),
        -Math.sin(a) * Math.sin(b),
        Math.cos(a) * Math.cos(b),
      ];
      return {
        matrix: new Float32Array(m),
        position: new DOMPoint(m[12], m[13], m[14], 1),
        orientation: new DOMPoint(...q),
        get inverse() {
          return { matrix: new Float32Array(inverse(m)) };
        },
      };
    };
    const lens = () => {
      const f = Math.max(innerWidth, innerHeight) / 2 / Math.tan(FOV / 2);
      return new Float32Array([
        ...[(2 * f) / innerWidth, 0, 0, 0],
        ...[0, (2 * f) / innerHeight, 0, 0],
        ...[0, 0, -(FAR + NEAR) / (FAR - NEAR), -1],
        ...[0, 0, (-2 * FAR * NEAR) / (FAR - NEAR), 0],
      ]);
    };
    /** Where a point of the room is on the page, px; `null` behind the
     *  phone. */
    window["__onPage"] = (point) => {
      const [x, y, z] = moved(inverse(placed()), point);
      if (z > -NEAR) return null;
      const m = lens();
      return {
        x: (((m[0] * x) / -z + 1) / 2) * innerWidth,
        y: ((1 - (m[5] * y) / -z) / 2) * innerHeight,
      };
    };

    // ---- the browser's own interface ----
    const spaces = { viewer: new EventTarget(), local: new EventTarget() };
    class Session extends EventTarget {
      enabledFeatures = [
        ...["hit-test", "dom-overlay", "local-floor"],
        ...(hasDepth ? ["depth-sensing"] : []),
      ];
      inputSources = [];
      renderState = {};
      visibilityState = "visible";
      isOver = false;
      updateRenderState(next) {
        this.renderState = { ...this.renderState, ...next };
      }
      async requestReferenceSpace(kind) {
        return kind === "viewer" ? spaces.viewer : spaces.local;
      }
      async requestHitTestSource({ space, offsetRay }) {
        return { space, offsetRay, cancel() {} };
      }
      requestAnimationFrame(heard) {
        return requestAnimationFrame((time) => {
          if (!this.isOver) heard(time, frame);
        });
      }
      cancelAnimationFrame(id) {
        cancelAnimationFrame(id);
      }
      async end() {
        this.isOver = true;
        this.dispatchEvent(new Event("end"));
      }
    }
    const isOver = (block, x, z) =>
      Math.abs(x - block.x) < block.halfX &&
      Math.abs(z - block.z) < block.halfZ;
    const heightAt = (x, z) =>
      blocks.find((block) => isOver(block, x, z))?.topM ?? 0;
    /** So many times `way` from `from` is the next surface, also a side. */
    const farTo = (from, way) => {
      let far = way[1] < 0 ? -from[1] / way[1] : 20;
      for (const { x, z, halfX, halfZ, topM } of blocks) {
        const [least, most] = [
          [x - halfX, 0, z - halfZ],
          [x + halfX, topM, z + halfZ],
        ];
        const ends = from.map((v, i) =>
          [(least[i] - v) / way[i], (most[i] - v) / way[i]].sort(
            (a, b) => a - b,
          ),
        );
        const enters = Math.max(...ends.map(([a]) => a));
        const leaves = Math.min(...ends.map(([, b]) => b));
        if (enters > 0 && enters < leaves) far = Math.min(far, enters);
      }
      return far;
    };
    /** What a depth camera sees: along the way that the phone looks, metres.
     *  From the upper left of the picture, 0 to 1. */
    const depthAt = (across, down) => {
      const m = lens();
      const way = [(2 * across - 1) / m[0], (1 - 2 * down) / m[5], -1];
      return farTo(held.eye, turned(placed(), way));
    };
    const frame = {
      getViewerPose() {
        const transform = transformOf(placed());
        const view = { eye: "none", transform, projectionMatrix: lens() };
        return { transform, emulatedPosition: false, views: [view] };
      },
      getHitTestResults({ space, offsetRay: ray }) {
        const at = space === spaces.viewer ? placed() : null;
        let from = [0, 0, 0];
        let way = [0, 0, -1];
        if (ray) {
          from = [ray.origin.x, ray.origin.y, ray.origin.z];
          way = [ray.direction.x, ray.direction.y, ray.direction.z];
        }
        if (at !== null) [from, way] = [moved(at, from), turned(at, way)];
        // The highest first: it lies over the others.
        for (const topM of [...blocks.map((block) => block.topM), 0]) {
          const t = (topM - from[1]) / way[1];
          const [x, z] = [from[0] + way[0] * t, from[2] + way[2] * t];
          if (!(t > 0) || t > 20 || heightAt(x, z) !== topM) continue;
          const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, topM, z, 1];
          const transform = {
            matrix: new Float32Array(matrix),
            position: new DOMPoint(x, topM, z, 1),
            orientation: new DOMPoint(0, 0, 0, 1),
          };
          return [{ getPose: () => ({ transform }) }];
        }
        return [];
      },
    };
    if (hasDepth) {
      frame.getDepthInformation = () => ({
        ...{ width: 160, height: 90 },
        getDepthInMeters: depthAt,
      });
    }
    window["XRWebGLLayer"] = class {
      framebuffer = null;
      ignoreDepthValues = true;
      framebufferWidth = innerWidth;
      framebufferHeight = innerHeight;
      getViewport() {
        return {
          ...{ x: 0, y: 0 },
          ...{ width: this.framebufferWidth, height: this.framebufferHeight },
        };
      }
    };
    window["XRRay"] = class {
      constructor(origin, direction) {
        this.origin = origin;
        this.direction = direction;
      }
    };
    Object.defineProperty(navigator, "xr", {
      configurable: true,
      value: {
        isSessionSupported: async () => true,
        requestSession: async () => new Session(),
        addEventListener() {},
        removeEventListener() {},
      },
    });
    WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
  }, given);
}

/** The phone is held like this from the next frame on.
 * @param {Page} page
 * @param {Held} held */
export const hold = (page, held) =>
  page.evaluate(
    (next) =>
      new Promise((done) => {
        window["__hold"](next);
        requestAnimationFrame(() => requestAnimationFrame(done));
      }),
    held,
  );

/** The phone goes from how it is held now to each of `stops` in turn, softly
 *  at both ends, in so many seconds. Resolves when it is there.
 * @param {Page} page
 * @param {[seconds: number, held: Held][]} stops */
export const glide = (page, stops) =>
  page.evaluate(async (all) => {
    const next = () => new Promise(requestAnimationFrame);
    for (const [seconds, to] of all) {
      const from = window["__held"]();
      const mix = (/** @type {number} */ a, /** @type {number} */ b, k) =>
        a + (b - a) * k;
      const beganMs = performance.now();
      for (let k = 0; k < 1;) {
        await next();
        k = Math.min(1, (performance.now() - beganMs) / 1000 / seconds);
        const soft = k * k * (3 - 2 * k);
        window["__hold"]({
          eye: from.eye.map((v, i) => mix(v, to.eye[i] ?? 0, soft)),
          yaw: mix(from.yaw, to.yaw ?? 0, soft),
          pitch: mix(from.pitch, to.pitch ?? 0, soft),
        });
      }
    }
  }, stops);

/** Everybody who is drawn now, pale or not: the feet in the room, metres.
 * @param {Page} page
 * @param {"ghosts" | "figures"} which
 * @returns {Promise<number[][]>} */
export const drawn = (page, which) =>
  page.evaluate((isPale) => window["__drawn"](isPale), which === "ghosts");

/** Where a point of the room is on the page, px; `null` behind the phone.
 * @param {Page} page
 * @param {[number, number, number]} point
 * @returns {Promise<Spot | null>} */
export const onPage = (page, point) =>
  page.evaluate((at) => window["__onPage"](at), point);

/** A place on the page where the room is touched and an upright line over
 *  `foot`, `tallM` high, is seen: the middle of what is seen of it. `null`
 *  when nothing is.
 * @param {Page} page
 * @param {[number, number, number]} foot
 * @param {number} tallM
 * @returns {Promise<Spot | null>} */
export const seenOf = (page, foot, tallM) =>
  page.evaluate(([[x, y, z], tall]) => {
    const spots = [];
    for (let up = 0.02; up < tall; up += 0.02) {
      const at = window["__onPage"]([x, y + up, z]);
      if (at === null) continue;
      const isIn = at.x > 1 && at.x < innerWidth - 1 && at.y > 1;
      if (!isIn || at.y > innerHeight - 1) continue;
      // A browser gives a tap right beside a button to that button.
      const isFree = [-1, 0, 1].every((i) =>
        [-1, 0, 1].every((j) => {
          const [px, py] = [at.x + 24 * i, at.y + 24 * j];
          const hit = document.elementFromPoint(px, py);
          return hit === null || hit.classList.contains("room");
        }),
      );
      if (isFree) spots.push(at);
    }
    return spots[Math.floor(spots.length / 2)] ?? null;
  }, /** @type {const} */ ([foot, tallM]));

/** Where a part of the controls of the figure at hand is on the page, px;
 *  `null` while it is not drawn.
 * @param {Page} page
 * @param {"ring" | "knob" | "dot" | "handle"} name
 * @returns {Promise<Spot | null>} */
export const partOn = (page, name) =>
  page.evaluate((wanted) => {
    const part = window["__controls"]()?.getObjectByName(wanted);
    if (!part?.visible) return null;
    return window["__onPage"](window["__inRoom"](part));
  }, name);

/** Where the figure at hand stands: the middle of its ring in the room, and
 *  the ring's radius, metres; `null` for nobody.
 * @param {Page} page
 * @returns {Promise<{ x: number, y: number, z: number, ringM: number } | null>} */
export const ringOf = (page) =>
  page.evaluate(() => {
    const ring = window["__controls"]()?.getObjectByName("ring");
    if (!ring?.visible) return null;
    const [x, y, z] = window["__inRoom"](ring);
    return { x, y, z, ringM: ring.scale.x };
  });

/** Fingers on the glass, the browser's own. A path is where one finger is
 *  from 0 to 1.
 * @param {Page} page */
export async function fingersOn(page) {
  const glass = await page.context().newCDPSession(page);
  const send = (
    /** @type {"touchStart" | "touchMove" | "touchEnd"} */ type,
    /** @type {Spot[]} */ at,
  ) =>
    glass.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at.map((spot, id) => ({ ...spot, id })),
    });
  return {
    /** They land, go along their paths and stay there.
     * @param {((share: number) => Spot)[]} paths */
    async go(paths, steps = 10) {
      await send(
        "touchStart",
        paths.map((path) => path(0)),
      );
      for (let i = 1; i <= steps; i++) {
        await send(
          "touchMove",
          paths.map((path) => path(i / steps)),
        );
        // The page hears of the fingers once in a frame.
        await page.evaluate(() => new Promise(requestAnimationFrame));
      }
    },
    lift: () => send("touchEnd", []),
  };
}
