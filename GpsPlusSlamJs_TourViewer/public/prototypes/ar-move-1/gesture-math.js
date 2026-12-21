// Pure maths of the AR gesture prototype: no DOM, no three.js, so
// gesture-math.test.js runs it in node and the page imports it unchanged.
// Screen points are CSS pixels with y pointing down.

/** Smallest and largest item size a pinch may give, in metres. */
export const SIZE_MIN_M = 0.2;
export const SIZE_MAX_M = 20;
/** Highest a model may be lifted above the floor, by handle or slider alike. */
export const ELEVATION_MAX_M = 8;

/** Below this start distance two touches count as one spot. */
const MIN_PINCH_START_PX = 1;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * The size after a pinch: the start size times the ratio of the current to
 * the start distance between the two fingers, kept inside the bounds.
 */
export function pinchSize(startSizeM, startDistPx, currentDistPx) {
  if (!(startDistPx >= MIN_PINCH_START_PX)) {
    return startSizeM;
  }
  return clamp(
    (startSizeM * currentDistPx) / startDistPx,
    SIZE_MIN_M,
    SIZE_MAX_M,
  );
}

/** The distance between two screen points. */
export function distancePx(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * How far the line between two fingers turned from (a0, b0) to (a1, b1), in
 * radians in (-PI, PI], positive for a clockwise turn on the screen.
 */
export function twistDelta(a0, b0, a1, b1) {
  const before = Math.atan2(b0.y - a0.y, b0.x - a0.x);
  const after = Math.atan2(b1.y - a1.y, b1.x - a1.x);
  let d = after - before;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * The twist so far plus the turn between the last two frames. Summing small
 * frame steps keeps a turn past half a circle continuous, where measuring
 * from the gesture's start would wrap it to the other direction.
 */
export function addTwist(totalRad, prevA, prevB, a, b) {
  return totalRad + twistDelta(prevA, prevB, a, b);
}

/**
 * The scene's origin: the floor height of the hit, under the phone, so the
 * items' distances count from where the tester stands.
 */
export function floorOrigin(phonePosition, hitPosition) {
  return { x: phonePosition.x, y: hitPosition.y, z: phonePosition.z };
}

/**
 * A twist of the whole gesture so far, less a dead zone: 0 inside it, and
 * counted from its edge outside, so the turn engages without a jump.
 */
export function twistPastDeadZone(totalRad, deadZoneRad) {
  if (Math.abs(totalRad) < deadZoneRad) {
    return 0;
  }
  return totalRad - Math.sign(totalRad) * deadZoneRad;
}

/**
 * The radius in pixels of a sphere of `radiusM` at `distanceM` in front of a
 * camera whose projection matrix has `projY` (element [5], 1 / tan(fovY / 2))
 * on a viewport `viewportHeightPx` tall.
 */
export function projectedRadiusPx(radiusM, distanceM, projY, viewportHeightPx) {
  if (!(distanceM > 0)) {
    return Infinity;
  }
  return (radiusM / distanceM) * projY * (viewportHeightPx / 2);
}

/**
 * How far to lift an item along the world's up axis so its view-space point
 * `centre` ({ y, z }, z < 0 in front) is drawn at screen height `targetNdcY`
 * (-1 bottom, 1 top). `up` is the world's up axis in view space ({ y, z }),
 * so a tilted phone is accounted for. Null when lifting cannot move the
 * image vertically (the up axis lies along the view), and when the only
 * solution lies behind the camera (a target past the on-screen point where
 * vertical lines meet, with the phone tilted steeply down).
 */
export function liftForScreenY(centre, up, projY, targetNdcY) {
  const den = projY * up.y + targetNdcY * up.z;
  if (Math.abs(den) < 1e-6) {
    return null;
  }
  const lift = (-targetNdcY * centre.z - projY * centre.y) / den;
  if (centre.z + lift * up.z >= 0) {
    return null;
  }
  return lift;
}

/** A view-space point's depth (for projection) and straight-line distance. */
export function viewDistances(v) {
  return { depth: -v.z, range: Math.hypot(v.x, v.y, v.z) };
}

/**
 * One pointer holds a drag: `claim` succeeds only while nobody holds it,
 * `holds` and `release` answer only for the holder.
 */
export function createPointerHolder() {
  let holder = null;
  return {
    claim(id) {
      if (holder !== null) {
        return false;
      }
      holder = id;
      return true;
    },
    holds(id) {
      return holder === id;
    },
    release(id) {
      if (holder !== id) {
        return false;
      }
      holder = null;
      return true;
    },
  };
}

/** An item's touch target: its own size on screen, never below the minimum. */
export function touchRadiusPx(projectedPx, minRadiusPx) {
  return Math.max(projectedPx, minRadiusPx);
}

/**
 * The id of the item a tap hits, or null. Each candidate is
 * `{ id, x, y, r, behind? }` (centre and radius on screen). Among the targets
 * that hold the tap, the one whose centre is nearest relative to its target
 * radius wins, so a small far item stays pickable in front of a big near one.
 */
export function pickItem(candidates, tap, minRadiusPx) {
  let best = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    if (c.behind) {
      continue;
    }
    const radius = touchRadiusPx(c.r, minRadiusPx);
    const d = distancePx(c, tap);
    if (d > radius) {
      continue;
    }
    const score = d / radius;
    if (score < bestScore) {
      bestScore = score;
      best = c.id;
    }
  }
  return best;
}

/** Whether every finger starts inside the item's two-finger target. */
export function fingersStartOnItem(item, fingers, minRadiusPx) {
  const radius = touchRadiusPx(item.r, minRadiusPx);
  return fingers.every((f) => distancePx(item, f) <= radius);
}

/**
 * The screen height in NDC (-1 bottom, 1 top) a finger reaches after a
 * vertical drag of `dyPx` CSS pixels (down is positive) from `startNdcY`.
 */
export function ndcYAfterDrag(startNdcY, dyPx, viewportHeightPx) {
  return startNdcY - (2 * dyPx) / viewportHeightPx;
}

/** A length for the HUD: centimetres below 1 m, decimetres to 10 m, then metres. */
export function formatMetres(m) {
  if (m < 1) return `${m.toFixed(2)} m`;
  if (m < 10) return `${m.toFixed(1)} m`;
  return `${m.toFixed(0)} m`;
}

const VARIANTS = {
  height: ["handle", "sheet"],
  twofinger: ["anywhere", "item"],
};

/**
 * The page's switches from a URL query: `height` (handle, sheet) and
 * `twofinger` (anywhere, item). A missing or unknown value takes the first
 * choice; unknown ones are listed as `key=value` so the page can say so.
 */
export function parseVariant(search) {
  const params = new URLSearchParams(search);
  const result = { unknown: [] };
  for (const [key, choices] of Object.entries(VARIANTS)) {
    const value = params.get(key);
    if (value !== null && !choices.includes(value)) {
      result.unknown.push(`${key}=${value}`);
    }
    result[key] = choices.includes(value) ? value : choices[0];
  }
  return {
    height: result.height,
    twofinger: result.twofinger,
    unknown: result.unknown,
  };
}
