// The synthetic take, 20 s: a squirrel that was meant to go from the floor to
// the table and on to the chair, but was carried past both along the floor;
// and the King it talks to. Nothing here ever changes: pins are values beside
// it. Metres, seconds, radians; yaw 0 looks along -Z, + turns left.

export const LENGTH_S = 20;

/** Who says what, for the subtitles and the mouths. */
export const LINES = Object.freeze([
  { who: "squirrel", from: 0.5, to: 3.6, text: "Psst! King! Down here, on the floor!" },
  { who: "king", from: 3.8, to: 6.2, text: "Who speaks? I see nobody." },
  { who: "squirrel", from: 6.9, to: 9.4, text: "Now I stand right on your table." },
  { who: "king", from: 9.6, to: 11.6, text: "Among my best plates? Get off!" },
  { who: "squirrel", from: 13.9, to: 16.6, text: "Fine. Then I take your chair." },
  { who: "king", from: 16.8, to: 18.4, text: "That is MY chair!" },
  { who: "squirrel", from: 18.5, to: 19.8, text: "Was." },
]);

export const KING_AT = Object.freeze({ x: -0.9, y: 0, z: -0.02 });

/** Where the squirrel was carried: it stands from `from` to `to`, and walks
 *  from one to the next. */
const STANDS = [
  { from: 0, to: 4.4, x: -0.5, z: 0.62 },
  { from: 6.4, to: 12, x: -0.03, z: 0.16 },
  { from: 13.6, to: LENGTH_S, x: 0.33, z: 0.44 },
];

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => clamp01(v) ** 2 * (3 - 2 * clamp01(v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The yaw that looks from `a` to `b`. */
export const yawTo = (a, b) => Math.atan2(a.x - b.x, a.z - b.z);

/** Where it stands and talks: towards the King, but never with its back to
 *  the audience in front, as actors do. */
function talkingYaw(from) {
  const audience = Math.PI;
  const away = wrap(yawTo(from, KING_AT) - audience);
  return audience + Math.min(1.25, Math.max(-1.25, away));
}

/** What is said at `t`, or null. */
export const lineAt = (t) => LINES.find((line) => t >= line.from && t < line.to) ?? null;

/** How loud `who` is at `t`, 0 to 1: about four syllables a second. */
export function loudAt(who, t) {
  const line = lineAt(t);
  return line?.who === who ? Math.abs(Math.sin(4 * Math.PI * (t - line.from))) : 0;
}

/** The ground path alone. */
function groundAt(t) {
  const i = Math.max(0, STANDS.findLastIndex((s) => s.from <= t));
  const at = STANDS[i];
  const next = STANDS[i + 1];
  if (!next || t <= at.to) return { x: at.x, z: at.z, k: 0, at, next };
  const k = smooth((t - at.to) / (next.from - at.to));
  // Not a straight line: nobody carries a phone along a ruler.
  const bow = 0.07 * Math.sin(Math.PI * k);
  return { x: at.x + (next.x - at.x) * k + bow * 0.4, z: at.z + (next.z - at.z) * k + bow, k, at, next };
}

/**
 * The squirrel as it was acted.
 * @returns {{ x, y, z, yaw, pitch, roll, rise }} the ground under it, where it
 *   looks, and how far its head is above its rest: the acted hops and bobs
 */
export function squirrelAt(time) {
  const t = Math.min(LENGTH_S, Math.max(0, time));
  const { x, z, k, at, next } = groundAt(t);
  const toKing = talkingYaw(at);
  let yaw = toKing;
  if (next && k > 0) {
    // It looks where it goes, and back to the King when it is there.
    const along = yawTo(at, next);
    yaw += wrap(along - toKing) * smooth(k * 6);
    yaw += wrap(talkingYaw(next) - along) * smooth(k * 6 - 5);
  }
  const glance = (from, to, size) => size * smooth((t - from) * 5) * (1 - smooth((t - to) * 5));
  yaw += glance(1.6, 2.2, 0.9) + glance(8.2, 8.9, 0.8) + glance(10.4, 11, 0.7) + glance(16.9, 17.6, 0.9);
  const loud = loudAt("squirrel", t);
  const walking = next && t > at.to ? Math.abs(Math.sin((t - at.to) * 11)) * 0.035 : 0;
  const hop = (from) => (t > from && t < from + 0.4 ? 0.09 * Math.sin((Math.PI * (t - from)) / 0.4) : 0);
  return {
    x,
    y: 0,
    z,
    yaw,
    pitch: 0.16 + 0.1 * loud * Math.sin(t * 9),
    roll: 0.09 * Math.sin(t * 1.7),
    rise: 0.012 * loud + walking + hop(2.6) + hop(7.4) + hop(16) + hop(19),
  };
}

/** The King: he stands, sways and looks for the voice. */
export function kingAt(time) {
  const t = Math.min(LENGTH_S, Math.max(0, time));
  const loud = loudAt("king", t);
  const { x, z } = groundAt(t);
  const searching = 0.6 * Math.sin(t * 1.4) * (1 - smooth((t - 5) / 2));
  return {
    ...KING_AT,
    yaw: yawTo(KING_AT, { x, z }) + searching,
    pitch: -0.2 + 0.06 * loud * Math.sin(t * 8),
    roll: 0.03 * Math.sin(t * 0.9),
    rise: 0.01 * Math.sin(t * 2) + 0.012 * loud,
  };
}
