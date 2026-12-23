// The head motions the theater-rig prototypes play: a port of the app's
// src/theater/synthetic-head-motion.ts (tracks.test.js holds the two
// together), the same motions placed on the stage, and the phone's own tilt.
// Metres, seconds, radians. A head looks along -Z, its left is -X, up is +Y.
import { Euler, Quaternion, Vector3 } from "three";

export const HEAD_MOTIONS = ["walk", "look", "nods", "lean", "hop"];

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const HEAD_HEIGHT_M = 1.6;
const NOD_AMPLITUDE_DEG = 15;
const NOD_CYCLE_S = 6;
const NOD_REACH_M = 0.12;
const LANDING_S = 0.04;
const HOP_HEAD_M = 0.2;

function pose(position, pitchDeg, yawDeg, rollDeg) {
  const q = new Quaternion().setFromEuler(
    new Euler(pitchDeg * RAD, yawDeg * RAD, rollDeg * RAD, "YXZ"),
  );
  return { position, rotation: [q.x, q.y, q.z, q.w] };
}

function walk(t) {
  const step = TAU * 1.9 * t;
  return pose(
    [0.02 * Math.sin(step / 2), HEAD_HEIGHT_M + 0.025 * Math.sin(step), -1.2 * t],
    1.5 * Math.sin(step),
    0,
    2 * Math.sin(step / 2),
  );
}

function look(t) {
  return pose(
    [0, HEAD_HEIGHT_M, 0],
    10 * Math.sin(TAU * 0.2 * t),
    60 * Math.sin(TAU * 0.25 * t),
    0,
  );
}

function nods(t) {
  // The integral of 3 - cos(...) Hz: from 2 to 4 Hz and back.
  const turns = 3 * t - (NOD_CYCLE_S / TAU) * Math.sin((TAU * t) / NOD_CYCLE_S);
  const pitch = NOD_AMPLITUDE_DEG * Math.sin(TAU * turns);
  return pose(
    [0, HEAD_HEIGHT_M + NOD_REACH_M * Math.sin(pitch * RAD), -NOD_REACH_M * Math.cos(pitch * RAD)],
    pitch,
    0,
    0,
  );
}

function smoothstep01(x) {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

function lean(t) {
  const u = ((t % 3) + 3) % 3;
  const k = smoothstep01((u - 0.5) / 0.6) - smoothstep01((u - 2) / 0.6);
  return pose([0.15 * k, HEAD_HEIGHT_M - 0.04 * k, 0], 0, 0, -20 * k);
}

function hardHop(t) {
  const n = Math.floor(t / 0.6);
  const air = Math.min(1, (t - n * 0.6) / 0.35);
  return { forward: 0.2 * (n + air), up: 0.4 * air * (1 - air), pitchDeg: 15 * Math.sin(TAU * air) };
}

function hop(t) {
  // The mean over the landing time turns the hard stop into a braked one.
  const steps = 16;
  let forward = 0;
  let up = 0;
  let pitchDeg = 0;
  for (let i = 0; i <= steps; i++) {
    const at = hardHop(t + (i / steps - 0.5) * LANDING_S);
    forward += at.forward / (steps + 1);
    up += at.up / (steps + 1);
    pitchDeg += at.pitchDeg / (steps + 1);
  }
  return pose([0, HOP_HEAD_M + up, -forward], pitchDeg, 0, 0);
}

const MOTIONS = { walk, look, nods, lean, hop };

/** Where the phone is, `t` seconds into `motion`: `{ position, rotation }` as arrays. */
export function headPoseAt(motion, t) {
  return MOTIONS[motion](t);
}

/** Each motion's head at rest, and the height of the figure it was made for. */
const REST = {
  walk: { y: HEAD_HEIGHT_M, z: 0, figure: 1.7 },
  look: { y: HEAD_HEIGHT_M, z: 0, figure: 1.7 },
  nods: { y: HEAD_HEIGHT_M, z: -NOD_REACH_M, figure: 1.7 },
  lean: { y: HEAD_HEIGHT_M, z: 0, figure: 1.7 },
  hop: { y: HOP_HEAD_M, z: 0, figure: 0.3 },
};

/**
 * `motion` for a figure `size` high that stays on the spot: at rest its head
 * is at (0, headY, 0). The way it walked is `travel` (metres forward), which
 * the stage shows by moving the ground. A person's motion is scaled down for
 * a small figure; a small figure's hop keeps its height on a large one.
 */
export function stagePoseAt(motion, t, { size, headY }) {
  const { position: p, rotation } = headPoseAt(motion, t);
  const rest = REST[motion];
  const scale = Math.min(1, size / rest.figure);
  const walks = motion === "walk" || motion === "hop";
  return {
    position: new Vector3(p[0], p[1] - rest.y, walks ? 0 : p[2] - rest.z)
      .multiplyScalar(scale)
      .add(new Vector3(0, headY, 0)),
    quaternion: new Quaternion(...rotation),
    travel: walks ? -p[2] * scale : 0,
  };
}

const BACK_CAMERA = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);

/** The way the phone's back looks, from a DeviceOrientationEvent's angles and
 *  the screen's angle (degrees). Held to the face, that is the head's way. */
export function tiltQuaternion(alpha, beta, gamma, screenAngle) {
  return new Quaternion()
    .setFromEuler(new Euler(beta * RAD, alpha * RAD, -gamma * RAD, "YXZ"))
    .multiply(BACK_CAMERA)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -screenAngle * RAD));
}

/** As far as a head pitches: at a quarter turn the angles of a quaternion are
 *  no longer unique, and beyond it they read as a head turned round. */
const MAX_PITCH = 85 * RAD;

/** The head's turn since `neutral`, each angle for itself. */
export function tiltToHead(tilt, neutral) {
  const a = new Euler().setFromQuaternion(tilt, "YXZ");
  const b = new Euler().setFromQuaternion(neutral, "YXZ");
  const pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, a.x - b.x));
  return new Quaternion().setFromEuler(new Euler(pitch, a.y - b.y, a.z - b.z, "YXZ"));
}

/**
 * Follows the phone's tilt. Resolves once a reading arrives, and rejects
 * with a sentence for the person when none does.
 * @returns {Promise<{ quaternion(): Quaternion, recentre(): void, stop(): void }>}
 */
export function startTilt({ target = window, timeoutMs = 1500 } = {}) {
  return new Promise((resolve, reject) => {
    let neutral = null;
    let latest = null;
    const stop = () => target.removeEventListener("deviceorientation", onTilt);
    const timer = setTimeout(() => {
      stop();
      reject(
        new Error(
          "This device reports no tilt. Open the page on a phone, and in Chrome allow motion sensors in the site settings.",
        ),
      );
    }, timeoutMs);
    function onTilt(e) {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      latest = tiltQuaternion(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? 0);
      // Only the first reading is rest: `latest` allows for a turned screen.
      neutral ??= latest;
      clearTimeout(timer);
      resolve({
        quaternion: () => tiltToHead(latest, neutral),
        // The way the phone is held now becomes rest.
        recentre: () => (neutral = latest),
        stop,
      });
    }
    target.addEventListener("deviceorientation", onTilt);
  });
}
