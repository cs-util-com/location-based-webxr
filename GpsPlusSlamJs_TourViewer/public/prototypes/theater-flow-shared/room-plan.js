// The fake room's ground plan, and the spot the phone goes to when a take is
// reviewed. No pictures here. Metres, radians; yaw 0 looks along -Z.

export const HALF = Object.freeze({ x: 3, z: 3.5 });
/** The low wall a small character is acted on: the middle of its top, and its
 *  size. It is a take's `place` once it gets a `yaw`. */
export const BENCH = Object.freeze({ x: 1.6, y: 0.48, z: -1.9, w: 1.3, d: 0.7 });
/** The furniture that a phone cannot stand in or see through. */
const TABLE = Object.freeze({ x: -HALF.x + 0.5, y: 0.75, z: 1, w: 0.8, d: 1.3 });
const PLANT = Object.freeze({ x: HALF.x - 0.45, y: 1.15, z: -1, w: 0.84, d: 0.84 });
const OBSTACLES = [BENCH, TABLE, PLANT];

const RAD = Math.PI / 180;
const STAND_M = 1.5;
/** Room between the phone and a wall or a piece of furniture. */
const GAP_M = 0.3;
/** A figure nearer than this in front of the phone fills the picture. */
const CLOSE_M = 1.4;
/** Air around the figure, as a factor. */
const AIR = 1.15;
/** Half a figure's width, part of its height. */
const HALF_WIDTH = 0.2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The camera's upright angle, degrees: the long side of the screen always
 *  has the same angle, as when a phone is turned. */
export function lensFor(aspect) {
  return aspect > 1 ? (2 * Math.atan(Math.tan(33 * RAD) / aspect)) / RAD : 66;
}

/** Whether the floor point (x, z) is in `box`, grown by `gap`. */
const inBox = (box, x, z, gap) => Math.abs(x - box.x) < box.w / 2 + gap && Math.abs(z - box.z) < box.d / 2 + gap;

/** Whether `box` hides `feet` (`{ x, y, z }`) from the phone. */
function hides(box, phone, feet) {
  // A figure on the bench stands on this box and is seen over its edge.
  if (inBox(box, feet.x, feet.z, 0)) return feet.y < box.y;
  for (let k = 0.02; k < 1; k += 0.02) {
    const height = phone.eye + (feet.y - phone.eye) * k;
    if (height < box.y && inBox(box, phone.x + (feet.x - phone.x) * k, phone.z + (feet.z - phone.z) * k, 0)) return true;
  }
  return false;
}

/** Whether a figure at `s` is in the way of the phone looking at `own`. */
function covers(s, sizeM, phone, frame, own) {
  const ahead = (phone.x - s.x) * Math.sin(phone.yaw) + (phone.z - s.z) * Math.cos(phone.yaw);
  if (ahead <= 0) return false;
  if (Math.hypot(s.x - phone.x, s.z - phone.z) < CLOSE_M * (sizeM / 1.7)) return true;
  return own.some((o) => {
    const dx = o.x - phone.x;
    const dz = o.z - phone.z;
    const k = ((s.x - phone.x) * dx + (s.z - phone.z) * dz) / (dx * dx + dz * dz);
    const aside = Math.hypot(phone.x + k * dx - s.x, phone.z + k * dz - s.z);
    return k > 0 && k < 1 && aside < HALF_WIDTH * (sizeM + frame.sizeM * k);
  });
}

/**
 * Where to stand to see all of a figure's way, as near to its front as can be:
 * far enough for its width and height, off the furniture and not behind it,
 * and where no other figure passes in front. When no side has all of that,
 * the one that lacks least.
 * @param {{ x, y, z, yaw, reachM, sizeM, riseM?, spots?, atM? }} frame what
 *   `takeFrame` gives; without `spots`, the circle of `reachM` counts. With
 *   `atM`, the spot exactly that far in front is taken as it is
 * @param {number} aspect the screen's width by its height
 * @param {{ spots: { x, z }[], sizeM: number }[]} others the other figures
 * @returns {{ x, z, yaw, pitch, eye }} the phone's place and look
 */
export function reviewSpot(frame, aspect, others = []) {
  const { x, y, z, reachM, sizeM, riseM = 0 } = frame;
  const tanUp = Math.tan((lensFor(aspect) / 2) * RAD);
  const halfTall = ((sizeM + riseM) / 2) * AIR;
  // At its nearest the figure is `reachM` closer than the middle of its way.
  const distanceM = frame.atM ?? Math.max(1.6 * sizeM, (reachM + 0.35 * sizeM) / (tanUp * aspect), halfTall / tanUp + reachM);
  const eye = sizeM < 1 ? y + 1.2 * sizeM : STAND_M;
  const own =
    frame.spots ??
    [{ x, z }, ...[0, 60, 120, 180, 240, 300].map((d) => ({ x: x + reachM * Math.sin(d * RAD), z: z + reachM * Math.cos(d * RAD) }))];
  // A small figure hides nothing worth seeing of a tall one.
  const rivals = others.filter((o) => o.sizeM > sizeM / 2);
  const moments = Math.max(1, rivals.reduce((sum, o) => sum + o.spots.length, 0));

  let best = null;
  for (let turn = 0; turn <= (frame.atM ? 0 : 24); turn++) {
    // 0, 15, -15, 30, ... degrees from the front.
    const degrees = 15 * Math.ceil(turn / 2) * (turn % 2 ? 1 : -1);
    const way = frame.yaw + degrees * RAD;
    const phone = {
      x: clamp(x - Math.sin(way) * distanceM, GAP_M - HALF.x, HALF.x - GAP_M),
      z: clamp(z - Math.cos(way) * distanceM, GAP_M - HALF.z, HALF.z - GAP_M),
      eye,
    };
    const farM = Math.hypot(phone.x - x, phone.z - z);
    phone.yaw = Math.atan2(phone.x - x, phone.z - z);
    phone.pitch = Math.atan2(y + (sizeM + riseM) / 2 - eye, farM);
    const short = Math.max(0, 0.97 - farM / distanceM);
    const inside = OBSTACLES.some((box) => inBox(box, phone.x, phone.z, GAP_M)) ? 1 : 0;
    const hidden = own.filter((o) => OBSTACLES.some((box) => hides(box, phone, { ...o, y: y + 0.02 }))).length / own.length;
    const covered = rivals.reduce((sum, o) => sum + o.spots.filter((s) => covers(s, o.sizeM, phone, frame, own)).length, 0) / moments;
    // The turn away from the front only decides between equals.
    const cost = 4 * inside + 3 * short + 2 * hidden + 2 * covered + Math.abs(degrees) / 1e5;
    if (!best || cost < best.cost) best = { cost, phone };
  }
  return best.phone;
}
