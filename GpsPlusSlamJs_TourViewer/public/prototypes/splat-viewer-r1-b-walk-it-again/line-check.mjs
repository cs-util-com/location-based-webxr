/**
 * Measures the guessed line against the walked one of the made-up package:
 * `node line-check.mjs`. It bends the courtyard and widens each stretch the
 * way a trained one is (it keeps splats up to 32 m from where a photo was
 * taken), because the package as it is flatters the guess. It exits 1 when
 * the plain package is guessed worse than 1 m on average.
 */
import { buildDemoPackage } from '../splat-viewer-shared/splat-demo-package.mjs';
import { guessStretch, joinGuesses, placeAt, readPoints, smoothPiece } from './line.js';

const pkg = buildDemoPackage({ density: 0.4 });

/** A trained cloud is dense where the photos were and thin far off. How fast
 *  it thins in a real file is not known here, so both ends are measured:
 *  not at all, and with the square of the distance from this many metres. */
const THIN_FROM_M = 4;
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** The courtyard bent into an arc of `degrees` over its 84 m. */
const bend = (degrees) => {
  const k = (degrees * Math.PI) / 180 / 84;
  return ([x, y, z]) => {
    if (k === 0) return [x, y, z];
    const r = 1 / k;
    const a = -z * k;
    return [r - (r - x) * Math.cos(a), y, -(r - x) * Math.sin(a)];
  };
};

function measure(degrees, reachM, thinning) {
  const warp = bend(degrees);
  const walked = pkg.path.map((p) => [...warp(p), p[3]]);
  const own = pkg.stretches.map((s) => readPoints(s.ply).points);
  const every = own.flat();
  const guesses = pkg.stretches.map(({ info }, i) => {
    const points =
      reachM === 0
        ? own[i]
        : every.filter((p) => {
            const away = Math.max(info.fromM + p[2], -p[2] - info.toM, 0);
            return away < reachM && (!thinning || random() < Math.min(1, (THIN_FROM_M / Math.max(away, 0.1)) ** 2));
          });
    return { fromM: info.fromM, toM: info.toM, points: guessStretch(points.map(warp), info.toM - info.fromM) };
  });
  const pieces = joinGuesses(guesses).map((p) => smoothPiece(p));
  const off = [];
  const turned = [];
  for (const w of walked) {
    const { p, yaw } = placeAt(pieces, w[3]);
    // Beside the line, and along it: only the first puts you in a wall.
    off.push([Math.min(...walked.map((q) => Math.hypot(q[0] - p[0], q[2] - p[2]))), Math.hypot(w[0] - p[0], w[2] - p[2]), Math.abs(w[1] - p[1])]);
    const d = yaw - placeAt([walked], w[3]).yaw;
    turned.push(Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * (180 / Math.PI));
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  return {
    bendDegrees: degrees,
    reachM: reachM || 3,
    thinning,
    pieces: pieces.length,
    besideMean: mean(off.map((o) => o[0])),
    besideWorst: Math.max(...off.map((o) => o[0])),
    alongMean: mean(off.map((o) => o[1])),
    heightMean: mean(off.map((o) => o[2])),
    turnedMean: mean(turned),
  };
}

const rows = [0, 45, 90, 180, 270].flatMap((d) => [[0, false], [12, true], [32, true], [32, false]].map(([r, t]) => measure(d, r, t)));
console.table(rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 100) / 100 : v]))));

// How few points the file would need: the walked line with a hand's sway
// (6 cm each step) kept every so many metres, against all of it.
const swaying = pkg.path.length > 0
  ? Array.from({ length: 841 }, (_, i) => {
      const m = i / 10;
      const { p } = placeAt([pkg.path], m);
      return [p[0] + 0.06 * Math.sin(m * 4.5), p[1] + 0.03 * Math.sin(m * 9), p[2], m];
    })
  : [];
for (const every of [0.5, 1, 2, 5]) {
  const kept = swaying.filter((_, i) => i % (every * 10) === 0 || i === 840);
  const [a, b] = [smoothPiece(swaying), smoothPiece(kept)];
  const worst = Math.max(...pkg.path.map(([, , , m]) => {
    const [p, q] = [placeAt([a], m).p, placeAt([b], m).p];
    return Math.hypot(...p.map((v, k) => v - q[k]));
  }));
  console.log(`one point every ${every} m: ${kept.length} points, ${kept.length * 3} numbers, at most ${worst.toFixed(2)} m off`);
}
process.exit(rows[0].besideMean < 1 ? 0 : 1);
