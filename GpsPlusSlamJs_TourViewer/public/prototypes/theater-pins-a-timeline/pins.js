// How pins correct a recorded take. Nothing here changes the recording: a
// pin holds the difference to it, and every picture is worked out anew from
// the recording, the pins and the moment alone. Metres, seconds, radians.

/** A correction higher than this raises the figure, and corrections whose
 *  heights differ by more than this are joined by a jump. */
export const JUMP_RISE_M = 0.1;
/** One jump: how long it takes, and how far it goes at most. */
export const JUMP_S = 0.6;
export const JUMP_REACH_M = 0.8;
/** A raised figure keeps this near to its pin's place, however far the
 *  recording walks: what it was put on ends somewhere. */
export const STAY_M = 0.25;
/** Raised pins nearer to each other than this need no jump. */
const SAME_PLACE_M = 0.1;
/** A jump rises above its higher end by this part of its length, at most this
 *  much. */
const JUMP_ARC = 0.35;
const JUMP_ARC_MAX_M = 0.18;
/** Slower than this is a standing figure in a hand that sways, m/s. */
const STILL_MPS = 0.09;
/** The recording moves between two pins when it walks at least this far, and
 *  far enough to carry the change: a change of more than this many times the
 *  walked way would slide the figure along faster than it walks. */
const WALK_MIN_M = 0.2;
const WALK_CARRIES = 3;
/** How long before a pin the figure turns to whom it looks at, or away. */
export const LOOK_S = 0.4;
/** The slow part of the recorded turn: its mean over this long. */
const SLOW_TURN_S = 2;
/** The most a look goes up or down by itself. */
const LOOK_PITCH_MAX = 0.35;
/** Two pins are at least this far apart in time. */
export const PIN_NEAR_S = 0.3;
/** Higher above what is below than this is in the air. */
const AIR_M = 0.05;

const HZ = 30;
const SWAY_S = 0.2;
const NONE = Object.freeze({ x: 0, y: 0, z: 0, yaw: 0, logSize: 0, nod: 0, roll: 0 });
const KEYS = Object.keys(NONE);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, w) => a + (b - a) * w;
const smooth = (u) => u * u * (3 - 2 * u);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The mean of `list` over `reach` entries to each side. */
function mean(list, reach) {
  const sums = [0];
  for (const v of list) sums.push(sums.at(-1) + v);
  return list.map((_, i) => {
    const from = Math.max(0, i - reach);
    const to = Math.min(list.length, i + reach + 1);
    return (sums[to] - sums[from]) / (to - from);
  });
}

/**
 * Reads a take once, for what a single moment does not tell.
 * @param {(t: number) => { x, y, z, yaw, pitch, roll, rise }} sample the
 *   recording: the feet, the head's look, and how high a step lifts it; `yaw`
 *   goes on past a full turn
 * @returns {{ sample, lengthS, walked(t): number, slowYaw(t): number }}
 *   `walked` is the way gone since the start, without the hand's sway
 */
export function prepareTake(sample, lengthS) {
  const samples = Array.from({ length: Math.round(lengthS * HZ) + 1 }, (_, i) => sample(i / HZ));
  const reach = Math.round(SWAY_S * HZ);
  const [xs, zs] = ["x", "z"].map((key) => mean(samples.map((s) => s[key]), reach));
  let way = 0;
  const walked = xs.map((x, i) => {
    const step = i ? Math.hypot(x - xs[i - 1], zs[i] - zs[i - 1]) : 0;
    if (step * HZ > STILL_MPS) way += step;
    return way;
  });
  const slow = mean(samples.map((s) => s.yaw), Math.round((SLOW_TURN_S / 2) * HZ));
  const read = (list) => (t) => {
    const at = clamp(t * HZ, 0, list.length - 1);
    const i = Math.min(list.length - 2, Math.floor(at));
    return mix(list[i], list[i + 1], at - i);
  };
  return { sample, lengthS, walked: read(walked), slowYaw: read(slow) };
}

const apart = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

const isRaised = (pin) => pin.y > JUMP_RISE_M;

/** What the pin `pin` alone makes of the moment `t`: its own correction, less
 *  what a raised figure does not walk. At the pin's moment nothing is less. */
function heldBy(take, pin, t) {
  if (!isRaised(pin)) return pin;
  const then = take.sample(pin.t);
  const now = take.sample(t);
  const x = now.x - then.x;
  const z = now.z - then.z;
  const way = Math.hypot(x, z);
  if (way < 1e-9) return pin;
  // As acted near the pin, slower the further off, never beyond STAY_M.
  const less = (STAY_M * Math.tanh(way / STAY_M)) / way - 1;
  return { ...pin, x: pin.x + x * less, z: pin.z + z * less };
}

/**
 * Whether the figure jumps from pin `a` to pin `b`, and when.
 * @returns {{ from: number, to: number, hops: number, dist: number, isHop: boolean } | null}
 *   null when it walks: then the correction grows with the walked way. A
 *   change without `isHop` only blends, over the time of one jump.
 */
export function jumpsBetween(take, a, b) {
  const rise = Math.abs(b.y - a.y);
  const walked = take.walked(b.t) - take.walked(a.t);
  const isOnFloor = !isRaised(a) && !isRaised(b);
  if (isOnFloor && rise <= JUMP_RISE_M && walked >= Math.max(WALK_MIN_M, apart(a, b) / WALK_CARRIES)) return null;
  const dist = Math.hypot(apart(heldBy(take, a, b.t), b), rise);
  const isHop = dist >= (isRaised(a) && isRaised(b) ? SAME_PLACE_M : 0.01);
  const hops = Math.max(1, Math.ceil(dist / JUMP_REACH_M - 1e-9));
  return { from: Math.max(a.t, b.t - hops * JUMP_S), to: b.t, hops, dist, isHop };
}

function blend(a, b, w) {
  return Object.fromEntries(KEYS.map((key) => [key, mix(a[key], b[key], w)]));
}

function jumping(take, a, b, jump, t, groundAt) {
  const { from, to, hops, dist, isHop } = jump;
  const u = (t - from) / (to - from);
  const now = blend(a, b, smooth(u));
  /** The place of the correction at the moment `at`. */
  const across = (at) => {
    const [p, q] = [heldBy(take, a, at), heldBy(take, b, at)];
    const w = (at - from) / (to - from);
    return { x: mix(p.x, q.x, w), z: mix(p.z, q.z, w) };
  };
  Object.assign(now, across(t));
  if (!isHop) return now;
  /** The height of the correction where hop `k` starts. */
  const landing = (k) => {
    if (k === 0) return a.y;
    if (k === hops) return b.y;
    if (!groundAt) return Math.min(a.y, b.y);
    const at = mix(from, to, k / hops);
    const own = take.sample(at);
    const c = across(at);
    return groundAt(own.x + c.x, own.z + c.z) - own.y;
  };
  const hop = Math.min(hops - 1, Math.floor(u * hops));
  const y0 = landing(hop);
  const y1 = landing(hop + 1);
  // Thrown from one height to the other, over an arc above the higher one.
  const top = Math.max(y0, y1) + Math.min(JUMP_ARC_MAX_M, (JUMP_ARC * dist) / hops);
  const up = Math.sqrt(top - y0);
  now.y = top - (up - (u * hops - hop) * (up + Math.sqrt(top - y1))) ** 2;
  now.air = true;
  return now;
}

/**
 * The correction at the moment `t`. `pins` are in the order of time. With
 * `groundAt(x, z)` a jump of several hops lands on what is there in between.
 */
export function correctionAt(take, pins, t, { groundAt } = {}) {
  if (pins.length === 0) return NONE;
  const next = pins.findIndex((pin) => pin.t > t);
  if (next === 0) return heldBy(take, pins[0], t);
  const a = pins.at(next < 0 ? -1 : next - 1);
  if (next < 0) return heldBy(take, a, t);
  const b = pins[next];
  const jump = jumpsBetween(take, a, b);
  if (jump) return t <= jump.from ? heldBy(take, a, t) : jumping(take, a, b, jump, t, groundAt);
  const start = take.walked(a.t);
  return blend(a, b, (take.walked(t) - start) / (take.walked(b.t) - start));
}

/** Whom the figure looks at, how much (0 to 1). */
function lookAt(pins, t) {
  const index = pins.findLastIndex((pin) => pin.t <= t);
  const now = pins[index]?.lookAt ?? null;
  const next = pins[index + 1];
  const soon = next ? smooth(clamp((t - (next.t - LOOK_S)) / LOOK_S, 0, 1)) : 0;
  if (!next || soon === 0 || next.lookAt === now) return { who: now, much: now ? 1 : 0 };
  // From one to another by way of the recorded look.
  if (now && next.lookAt) return soon < 0.5 ? { who: now, much: 1 - 2 * soon } : { who: next.lookAt, much: 2 * soon - 1 };
  return next.lookAt ? { who: next.lookAt, much: soon } : { who: now, much: 1 - soon };
}

/**
 * The corrected figure at the moment `t`.
 * @param {{ groundAt?(x, z): number, whereIs?(who, t): { x, z, headY } }} room
 *   `whereIs` tells where someone who is looked at stands, and how high the
 *   head is
 * @returns {{ x, y, z, yaw, pitch, roll, rise, size, air }} `size` is a factor,
 *   `air` whether it is in a jump that a pin made
 */
export function figureAt(take, pins, t, room = {}) {
  const own = take.sample(t);
  const c = correctionAt(take, pins, t, room);
  const now = {
    x: own.x + c.x,
    y: own.y + c.y,
    z: own.z + c.z,
    yaw: own.yaw + c.yaw,
    pitch: own.pitch + c.nod,
    roll: own.roll + c.roll,
    rise: own.rise,
    size: Math.exp(c.logSize),
    air: c.air ?? false,
  };
  const { who, much } = lookAt(pins, t);
  const them = who && room.whereIs?.(who, t);
  if (them) {
    const towards = Math.atan2(now.x - them.x, now.z - them.z);
    now.yaw += much * wrap(towards + own.yaw - take.slowYaw(t) - now.yaw);
    const eyes = now.y + 0.7 * (room.sizeM ?? 0.5) * now.size;
    const up = Math.atan2(them.headY - eyes, Math.hypot(them.x - now.x, them.z - now.z));
    now.pitch += much * clamp(up / 2, -LOOK_PITCH_MAX, LOOK_PITCH_MAX);
  }
  return now;
}

/** The pin that belongs to the moment `t`, or null. */
export const pinAt = (pins, t) => pins.find((pin) => Math.abs(pin.t - t) < 1e-6) ?? null;

let made = 0;

/** `pins` with the one at `t` changed. Without a pin there a new one is made,
 *  which holds what was in effect, so that only the change shows. */
export function changePin(take, pins, t, change, room = {}) {
  const old = pinAt(pins, t);
  if (old) return pins.map((pin) => (pin === old ? { ...pin, ...change } : pin));
  const { air: _, ...now } = correctionAt(take, pins, t, room);
  const lookAtNow = pins.findLast((pin) => pin.t <= t)?.lookAt ?? null;
  made += 1;
  const pin = { ...now, lookAt: lookAtNow, ...change, id: `pin-${made}`, t };
  return [...pins, pin].sort((a, b) => a.t - b.t);
}

/** `pins` with the figure put at `place` (`{ x, y, z }`) at the moment `t`. */
export function placeAt(take, pins, t, place, room = {}) {
  const own = take.sample(t);
  return changePin(take, pins, t, { x: place.x - own.x, y: place.y - own.y, z: place.z - own.z }, room);
}

export const removePin = (pins, id) => pins.filter((pin) => pin.id !== id);

/** The stretches in which the figure hangs in the air without jumping,
 *  `{ from, to }`, looked at ten times a second. */
export function airStretches(take, pins, groundAt) {
  const stretches = [];
  let open = null;
  for (let i = 0; i <= take.lengthS * 10; i++) {
    const t = i / 10;
    const at = figureAt(take, pins, t, { groundAt });
    if (!at.air && at.y - groundAt(at.x, at.z) > AIR_M) {
      if (!open) stretches.push((open = { from: t, to: t }));
      open.to = t;
    } else open = null;
  }
  return stretches;
}
