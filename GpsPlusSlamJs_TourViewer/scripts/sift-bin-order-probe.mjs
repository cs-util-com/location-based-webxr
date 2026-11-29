#!/usr/bin/env node
/**
 * Which orientation bin does sift.js put a gradient in, relative to the
 * keypoint angle: VLFeat's order or COLMAP's UBC order? A shift or rotation
 * probe cannot tell (both frames get the same permutation), so this builds
 * synthetic corners whose two edge gradients point in known directions,
 * runs the pinned sift.js on them, and compares each descriptor's
 * per-orientation energy with what each convention predicts.
 *
 * Needs the network (it fetches the pinned file and checks its hash), so it
 * is a manual investigation, not part of the unit suite:
 *   node scripts/sift-bin-order-probe.mjs
 * Exit 0 when every keypoint follows VLFeat's order, 1 otherwise.
 * See sift-bin-order-probe.mjs.md.
 */
import { createHash } from "node:crypto";

/** The same pinned file as `src/checks/feature-match/method-sift.ts`. */
const SIFT_URL =
  "https://cdn.jsdelivr.net/gh/arrival-space/splat.js@a84620c05f210a304b2d8de1d5c9f19d3657126f/src/sfm/sift.js";
/** SHA-256 of that file with LF line ends. */
const SIFT_SHA256 =
  "4c75e5a2110a046ba957f415696d63eada1b460f449098f96fc1a6bfa65b2f59";

const BINS = 8;
const TAU = 2 * Math.PI;
const mod = (a, m) => ((a % m) + m) % m;

/**
 * The per-orientation energy a convention predicts for edges whose gradients
 * point at `phis` (atan2(gy, gx), x right, y down), for a keypoint at angle
 * `theta`. VLFeat: bin = 8 * mod(phi - theta, 2 pi) / (2 pi), split linearly
 * between its two neighbours. UBC: the same bin moved to (8 - k) % 8.
 */
function predictedBins(phis, theta, ubc) {
  const out = new Array(BINS).fill(0);
  for (const phi of phis) {
    let f = (BINS * mod(phi - theta, TAU)) / TAU;
    if (ubc) f = mod(BINS - f, BINS);
    const k = Math.floor(f);
    out[k % BINS] += 1 - (f - k);
    out[(k + 1) % BINS] += f - k;
  }
  return out;
}

function cosine(a, b) {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** A quadrant of brightness `level` at the image centre, on black. */
function corner(w, h, right, down, level) {
  const img = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inX = right ? x >= w / 2 : x < w / 2;
      const inY = down ? y >= h / 2 : y < h / 2;
      img[y * w + x] = inX && inY ? level : 0;
    }
  }
  return img;
}

async function loadSift() {
  const res = await fetch(SIFT_URL);
  if (!res.ok) throw new Error(`fetch ${SIFT_URL}: HTTP ${res.status}`);
  const text = (await res.text()).replace(/\r\n/g, "\n");
  const hash = createHash("sha256").update(text).digest("hex");
  if (hash !== SIFT_SHA256) {
    throw new Error(`sift.js hash ${hash} is not the pinned ${SIFT_SHA256}`);
  }
  const url = `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`;
  const mod = await import(url);
  return mod.detectSift;
}

async function main() {
  const detectSift = await loadSift();
  const W = 96;
  const H = 96;
  let keypoints = 0;
  let vlfeatWins = 0;
  for (const right of [true, false]) {
    for (const down of [true, false]) {
      // The two edges' gradients: the vertical edge points into the bright
      // side along x, the horizontal edge along y (y grows downward).
      const phis = [right ? 0 : Math.PI, down ? Math.PI / 2 : -Math.PI / 2];
      for (const level of [1, 0.5, 0.2]) {
        const r = detectSift(corner(W, H, right, down, level), W, H, 100);
        for (let i = 0; i < r.n; i++) {
          if (Math.hypot(r.x[i] - W / 2, r.y[i] - H / 2) > 6) continue;
          const seen = new Array(BINS).fill(0);
          for (let c = 0; c < 16; c++) {
            for (let k = 0; k < BINS; k++) {
              // RootSIFT bytes: their square is proportional to the energy.
              seen[k] += r.desc[i * 128 + c * BINS + k] ** 2;
            }
          }
          const theta = r.angle[i];
          const vl = cosine(seen, predictedBins(phis, theta, false));
          const ubc = cosine(seen, predictedBins(phis, theta, true));
          keypoints++;
          if (vl > ubc) vlfeatWins++;
          console.log(
            `corner ${right ? "right" : "left"}-${down ? "down" : "up"} level ${level}: theta ${((theta * 180) / Math.PI).toFixed(1)} deg, cos to VLFeat ${vl.toFixed(3)}, to UBC ${ubc.toFixed(3)}`,
          );
        }
      }
    }
  }
  console.log(
    `${vlfeatWins} of ${keypoints} keypoints follow VLFeat's bin order`,
  );
  if (keypoints === 0 || vlfeatWins !== keypoints) process.exit(1);
}

await main();
