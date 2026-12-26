// What the three figures did while they were recorded, made up in code: where
// they stand, where they look, how high their feet are. Metres and radians;
// yaw 0 looks at the audience, a positive one to its right.

const smooth = (u) => u * u * (3 - 2 * u);
const wave = (t, hz, phase = 0) => Math.sin(2 * Math.PI * hz * t + phase);

/** A way as `[seconds, x, z]`; it stands before, between and after. */
function along(way, t) {
  const next = way.findIndex(([s]) => s > t);
  if (next === 0) return { x: way[0][1], z: way[0][2], goes: 0 };
  if (next < 0) return { x: way.at(-1)[1], z: way.at(-1)[2], goes: 0 };
  const [a, b] = [way[next - 1], way[next]];
  const u = (t - a[0]) / (b[0] - a[0]);
  const w = smooth(u);
  const far = b[1] - a[1];
  return { x: a[1] + far * w, z: a[2] + (b[2] - a[2]) * w, goes: Math.sign(far) * 4 * u * (1 - u) * Math.min(1, Math.abs(far) * 3) };
}

const WAYS = {
  king: [[4.6, -0.85, 0], [7.4, -0.35, -0.3], [8.6, -0.35, -0.3], [11.6, -0.95, 0.1], [20.8, -0.95, 0.1], [23.6, -0.6, 0.15], [28, -0.6, 0.15], [31.5, -1.05, -0.2], [32.2, -1.05, -0.2], [35.6, -0.45, 0.2]],
  jester: [[11.5, 0.85, 0], [13.6, 0.4, -0.35], [16, 0.95, -0.1], [22.4, 0.95, -0.1], [25.6, 0.3, -0.45], [29.8, 0.9, 0], [35, 0.9, 0], [38, 0.7, 0.1]],
  squirrel: [[2.2, 0.55, 0.75], [4.4, -0.3, 0.85], [6.4, 0.1, 0.8], [12.6, 0.1, 0.8], [14.2, -0.55, 0.9], [18.4, 0.15, 0.75], [26.6, 0.15, 0.75], [28.4, 0.45, 0.85], [32, 0.45, 0.85], [36.5, 0, 0.9]],
};
/** Hops a second while it goes, and how high. */
const HOPS = { king: [0, 0], jester: [1.5, 0.12], squirrel: [2.6, 0.12] };

/** @returns {{ x, z, yaw, pitch, roll, rise: number }} at `t` of the recording */
export function movedAt(who, t) {
  const { x, z, goes } = along(WAYS[who], t);
  const [hz, high] = HOPS[who];
  const quick = who === "king" ? 0.6 : 1;
  return {
    x: x + 0.01 * wave(t, 0.23),
    z,
    yaw: 1.05 * goes + 0.22 * quick * wave(t, 0.17, who.length) - 0.16 * Math.sign(x),
    pitch: 0.05 * wave(t, 0.31, 1),
    roll: 0.05 * quick * wave(t, 0.27, 2),
    rise: high * Math.min(1, Math.abs(goes) * 2) * Math.abs(wave(t, hz / 2)),
  };
}
