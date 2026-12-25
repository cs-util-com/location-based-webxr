// The pin mathematics: a recording that never changes, corrections beside it,
// and the pose of any moment as a pure function of both. No DOM, no pictures,
// no memory of the moment before, so a seek shows what a play-through shows.
// Metres, seconds, radians; yaw 0 looks along -Z, + turns left.

/** A correction by more height than this raises the figure: onto a table, not
 *  over a doorstep. Raised pins closer together than this blend. */
export const LEVEL_M = 0.1;
/** While a pin raises the figure, its acted steps stay this near the pin's
 *  place, or they would lead off the table and on through the air. */
export const RAISED_REACH_M = 0.25;
/** A change is spread over the walking when the way walked is at least this
 *  many times as long as the change. */
export const WAY_PER_CHANGE = 1;
/** A recording that walked less than this between two pins stood still. */
export const STILL_M = 0.15;
/** Slower than this is standing: the hand's own drift. */
export const STILL_SPEED_M_S = 0.05;
/** One hop: how long it takes and how far it reaches. */
export const HOP_S = 0.6;
export const HOP_REACH_M = 0.8;
/** How far a hop rises above the higher of its two ends, at most. */
export const HOP_CLEAR_M = 0.16;
/** Pins nearer than this are one place: turn there, do not hop. */
export const SAME_PLACE_M = 0.02;
/** A change this close to a pin changes that pin. */
export const PIN_NEAR_S = 0.3;
/** Looking at someone sets in and ends within this time before a pin. */
export const LOOK_BLEND_S = 0.4;
/** The part of the acted turn slower than this window gives way to a look. */
export const SLOW_TURN_S = 2;
/** How much of the height difference to a taller partner the head looks up. */
const LOOK_UP_MAX = 0.45;

/** The fastest a hop within `HOP_REACH_M` moves: the start of one straight up. */
export const MAX_SPEED_M_S =
  (2 * (HOP_REACH_M + HOP_CLEAR_M + Math.sqrt((HOP_REACH_M + HOP_CLEAR_M) * HOP_CLEAR_M))) / HOP_S;

const STEP_S = 1 / 60;
const RUN_STEP_S = 0.05;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => clamp01(v) ** 2 * (3 - 2 * clamp01(v));
const mix = (a, b, k) => (k === 1 ? b : a + (b - a) * k);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mixSpot = (a, b, k) => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k) });
const between = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const isRaised = (pin) => pin.dy > LEVEL_M;
const mixTurn = (a, b, k) => (k === 1 ? b : a + wrap(b - a) * k);

const NONE = Object.freeze({ turn: 0, logSize: 0, nod: 0, roll: 0, lookAt: null });

/** The height at `k` of a hop from `y0` to `y1`: a thrown ball that clears
 *  the higher end by `clear`. */
function hopHeight(y0, y1, k, clear) {
  const up = Math.max(0, y1 - y0) + clear;
  const down = Math.max(0, y0 - y1) + clear;
  const top = Math.sqrt(up) / (Math.sqrt(up) + Math.sqrt(down));
  return k === 1 ? y1 : y0 + up * (1 - ((k - top) / top) ** 2);
}

/**
 * @param {{ track(t): { x, y, z, yaw, pitch, roll, rise }, lengthS: number,
 *   surfaceAt(x, z): number, targets?: Record<string, (t) => { x, y, z }> }} of
 *   `track` is the recording, `surfaceAt` the height a figure lands on
 *   between two hops, `targets` whom a pin's `lookAt` may name
 */
export function createMotion({ track, lengthS, surfaceAt, targets = {} }) {
  // How far the recording has walked by each step, standing left out, and
  // the running sum of its turn, for the slow part of it.
  const steps = Math.ceil(lengthS / STEP_S);
  const walked = [0];
  const turned = [0];
  for (let i = 1; i <= steps; i++) {
    const a = track((i - 1) * STEP_S);
    const b = track(Math.min(lengthS, i * STEP_S));
    const way = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    walked.push(walked[i - 1] + (way > STILL_SPEED_M_S * STEP_S ? way : 0));
    turned.push(turned[i - 1] + ((a.yaw + b.yaw) / 2) * STEP_S);
  }
  const lookUp = (sums, t) => {
    const at = Math.min(steps, Math.max(0, t / STEP_S));
    const i = Math.min(steps - 1, Math.floor(at));
    return sums[i] + (sums[i + 1] - sums[i]) * (at - i);
  };
  function slowYaw(t) {
    const from = Math.max(0, t - SLOW_TURN_S / 2);
    const to = Math.min(steps * STEP_S, t + SLOW_TURN_S / 2);
    return (lookUp(turned, to) - lookUp(turned, from)) / (to - from);
  }

  /** Where the figure is at `t` if `pin` were the only one. */
  function spotAt(t, pin) {
    const at = track(t);
    if (!isRaised(pin)) return { x: at.x + pin.dx, y: at.y + pin.dy, z: at.z + pin.dz };
    const from = track(pin.t);
    const way = Math.hypot(at.x - from.x, at.z - from.z);
    const k = way > 0 ? (RAISED_REACH_M * Math.tanh(way / RAISED_REACH_M)) / way : 1;
    return {
      x: from.x + pin.dx + (at.x - from.x) * k,
      y: at.y + pin.dy,
      z: from.z + pin.dz + (at.z - from.z) * k,
    };
  }

  /** How the figure gets from pin `a` to pin `b`. */
  function wayBetween(a, b) {
    const from = lookUp(walked, a.t);
    const length = lookUp(walked, b.t) - from;
    const land = spotAt(b.t, b);
    const change = between(spotAt(b.t, a), land);
    const raised = [a, b].filter(isRaised).length;
    const isOnePlace = change <= (raised === 2 ? LEVEL_M : SAME_PLACE_M);
    const isLevel = raised === 0 && Math.abs(b.dy - a.dy) <= LEVEL_M && length >= WAY_PER_CHANGE * change;
    if (length >= STILL_M && (isLevel || isOnePlace)) return { kind: "bend", from, length };
    if (isOnePlace) return { kind: "settle", start: Math.max(a.t, b.t - HOP_S), end: b.t };
    for (let hops = 1; ; hops++) {
      // Pins too close together for all hops make them quicker.
      const start = Math.max(a.t, b.t - hops * HOP_S);
      const leave = spotAt(start, a);
      const far = between(leave, land);
      if (far <= hops * HOP_REACH_M + 1e-9) return { kind: "hop", start, end: b.t, hops, leave, land };
    }
  }

  function hopSpot({ start, end, hops, leave, land }, t) {
    const all = clamp01((t - start) / (end - start)) * hops;
    const i = Math.min(hops - 1, Math.floor(all));
    const k = all - i;
    const stone = (n) => {
      if (n === 0) return leave;
      if (n === hops) return land;
      const x = mix(leave.x, land.x, n / hops);
      const z = mix(leave.z, land.z, n / hops);
      return { x, y: surfaceAt(x, z), z };
    };
    const p = stone(i);
    const q = stone(i + 1);
    const clear = Math.min(HOP_CLEAR_M, 0.04 + 0.3 * between(p, q));
    return { x: mix(p.x, q.x, k), y: hopHeight(p.y, q.y, k, clear), z: mix(p.z, q.z, k) };
  }

  /** The correction at `t`, and the place it leads to; no place without pins. */
  function correctionAt(pins, t) {
    if (pins.length === 0) return { ...NONE, spot: null, airborne: false, next: null, nextIn: Infinity };
    const after = pins.findIndex((pin) => pin.t > t);
    if (after <= 0) {
      const pin = pins.at(after === 0 ? 0 : -1);
      return { ...pin, spot: spotAt(t, pin), airborne: false, next: null, nextIn: Infinity };
    }
    const a = pins[after - 1];
    const b = pins[after];
    const way = wayBetween(a, b);
    const k =
      way.kind === "bend"
        ? clamp01((lookUp(walked, t) - way.from) / way.length)
        : smooth((t - way.start) / (way.end - way.start));
    const airborne = way.kind === "hop" && t > way.start;
    const walks = () => mixSpot(spotAt(t, a), spotAt(t, b), way.kind === "hop" ? 0 : k);
    return {
      turn: mixTurn(a.turn, b.turn, k),
      logSize: mix(a.logSize, b.logSize, k),
      nod: mix(a.nod, b.nod, k),
      roll: mix(a.roll, b.roll, k),
      lookAt: a.lookAt,
      spot: airborne ? hopSpot(way, t) : walks(),
      airborne,
      next: b,
      nextIn: b.t - t,
    };
  }

  /**
   * The figure at `t`. `pins` are sorted by their moment, as `withPin` keeps
   * them.
   * @returns {{ x, y, z, yaw, pitch, roll, rise, size, airborne }}
   */
  function poseAt(pins, t) {
    const acted = track(t);
    const c = correctionAt(pins, t);
    const spot = c.spot ?? { x: acted.x, y: acted.y, z: acted.z };
    const heading = (lookAt, turn) => {
      const target = targets[lookAt]?.(t);
      if (!target) return { yaw: acted.yaw + turn, pitch: 0 };
      const dx = target.x - spot.x;
      const dz = target.z - spot.z;
      return {
        yaw: Math.atan2(-dx, -dz) + acted.yaw - slowYaw(t),
        pitch: LOOK_UP_MAX * clamp01(((target.headM ?? 0) - spot.y) / Math.max(0.3, Math.hypot(dx, dz))),
      };
    };
    let look = heading(c.lookAt, c.turn);
    if (c.next && c.next.lookAt !== c.lookAt && c.nextIn < LOOK_BLEND_S) {
      const next = heading(c.next.lookAt, c.next.turn);
      const k = smooth(1 - c.nextIn / LOOK_BLEND_S);
      look = { yaw: mixTurn(look.yaw, next.yaw, k), pitch: mix(look.pitch, next.pitch, k) };
    }
    return {
      ...spot,
      yaw: look.yaw,
      pitch: acted.pitch + c.nod + look.pitch,
      roll: acted.roll + c.roll,
      rise: acted.rise,
      size: Math.exp(c.logSize),
      airborne: c.airborne,
    };
  }

  /**
   * The whole way for drawing.
   * @returns {{ runs: { kind: "stand" | "walk" | "hop", from, to,
   *   points: { t, x, y, z }[] }[], jumps: { from, to, hops }[] }}
   */
  function pathOf(pins) {
    const jumps = [];
    for (let i = 1; i < pins.length; i++) {
      const way = wayBetween(pins[i - 1], pins[i]);
      if (way.kind === "hop") jumps.push({ from: way.start, to: way.end, hops: way.hops });
    }
    const edges = jumps.flatMap((jump) => [jump.from, jump.to]);
    const count = Math.round(lengthS / RUN_STEP_S);
    const times = [...new Set([...edges, ...Array.from({ length: count + 1 }, (_, i) => (i * lengthS) / count)])];
    times.sort((a, b) => a - b);
    const runs = [];
    for (let i = 1; i < times.length; i++) {
      const [from, to] = [times[i - 1], times[i]];
      const middle = (from + to) / 2;
      let kind = "stand";
      if (jumps.some((jump) => middle > jump.from && middle < jump.to)) kind = "hop";
      else if (lookUp(walked, to) - lookUp(walked, from) > 1e-4) kind = "walk";
      if (runs.at(-1)?.kind !== kind) {
        const { x, y, z } = poseAt(pins, from);
        runs.push({ kind, from, to, points: [{ t: from, x, y, z }] });
      }
      const { x, y, z } = poseAt(pins, to);
      runs.at(-1).to = to;
      runs.at(-1).points.push({ t: to, x, y, z });
    }
    return { runs, jumps };
  }

  return { track, lengthS, poseAt, correctionAt, pathOf };
}

/** The pin that a change at `t` would change, or null. */
export function pinNear(pins, t) {
  const best = pins.reduce((a, b) => (a && Math.abs(a.t - t) <= Math.abs(b.t - t) ? a : b), null);
  return best && Math.abs(best.t - t) <= PIN_NEAR_S ? best : null;
}

/**
 * `pins` with the figure put at `t`: changes the pin close by, or adds one
 * that starts from how the figure is at that moment.
 * @param {{ x?, y?, z?, turn?, logSize?, nod?, roll?, lookAt? }} put a place in
 *   the room, and the other parts of a correction as they are to be
 */
export function withPin(motion, pins, t, { x, y, z, ...parts }) {
  const old = pinNear(pins, t);
  const at = old?.t ?? t;
  const acted = motion.track(at);
  let pin = old;
  if (!pin) {
    const pose = motion.poseAt(pins, at);
    const { turn, logSize, nod, roll, lookAt } = motion.correctionAt(pins, at);
    pin = { id: `pin-${at}`, t: at, turn, logSize, nod, roll, lookAt };
    Object.assign(pin, { dx: pose.x - acted.x, dy: pose.y - acted.y, dz: pose.z - acted.z });
  }
  const next = { ...pin, ...parts };
  if (x !== undefined) next.dx = x - acted.x;
  if (y !== undefined) next.dy = y - acted.y;
  if (z !== undefined) next.dz = z - acted.z;
  return [...pins.filter((o) => o !== old), Object.freeze(next)].sort((a, b) => a.t - b.t);
}

export const withoutPin = (pins, id) => pins.filter((pin) => pin.id !== id);
