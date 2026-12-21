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

/** Nearest a lifted item may come to the camera's plane, in metres. */
const MIN_LIFT_DEPTH_M = 0.1;

/**
 * How far to lift an item along the world's up axis so its view-space point
 * `centre` ({ y, z }, z < 0 in front) is drawn at screen height `targetNdcY`
 * (-1 bottom, 1 top). `up` is the world's up axis in view space ({ y, z }),
 * so a tilted phone is accounted for. Null when the target sits exactly where
 * vertical lines meet on screen (no lift reaches it, or every lift does), and
 * when the solution leaves the item less than 10 cm in front of the camera
 * or behind it (a target past that point, with the phone tilted steeply down).
 */
export function liftForScreenY(centre, up, projY, targetNdcY) {
  const den = projY * up.y + targetNdcY * up.z;
  if (Math.abs(den) < 1e-6) {
    return null;
  }
  const lift = (-targetNdcY * centre.z - projY * centre.y) / den;
  if (-(centre.z + lift * up.z) < MIN_LIFT_DEPTH_M) {
    return null;
  }
  return lift;
}

/**
 * The item's turn about the vertical after a two-finger twist. A clockwise
 * twist on the screen (positive) turns the item clockwise seen from above,
 * which is a negative turn about three.js's up axis.
 */
export function yawAfterTwist(startYaw, twistRad) {
  return startYaw - twistRad;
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

/**
 * Whether a screen point is on an item: on its shape (`hit`, from a ray
 * through the point against the item's meshes), or within the minimum disc
 * around its centre, which keeps a far item a few pixels wide hittable.
 */
function onItem(item, point, hit, minRadiusPx) {
  return hit === true || distancePx(item, point) <= minRadiusPx;
}

/**
 * The id of the item a tap hits, or null. Each candidate is
 * `{ id, x, y, rayHit?, hidden?, behind? }`: its centre on screen, whether the
 * tap's ray finds its shape (`itemAtOrNear`) and whether its centre lies
 * behind another item (`isHidden`). A hidden item counts only when the ray
 * finds it, so a tap never reaches through one item to another's centre.
 * Among the items the tap is on, the one whose centre is nearest in pixels
 * wins: a tap a little off the tiny far pin lies nearer its centre than that
 * of a big near model beside it. At equal distance the item under the ray
 * wins, then the smaller id, so the order of the candidates never decides.
 */
export function pickItem(candidates, tap, minRadiusPx) {
  let best = null;
  for (const c of candidates) {
    if (c.behind || (c.hidden && !c.rayHit) || !onItem(c, tap, c.rayHit, minRadiusPx)) {
      continue;
    }
    const d = distancePx(c, tap);
    if (best === null || beats(d, c, best)) {
      best = { d, id: c.id, rayHit: c.rayHit === true };
    }
  }
  return best === null ? null : best.id;
}

function beats(d, c, best) {
  if (d !== best.d) {
    return d < best.d;
  }
  const rayHit = c.rayHit === true;
  if (rayHit !== best.rayHit) {
    return rayHit;
  }
  return c.id < best.id;
}

/**
 * The item a ray sees first: `intersections` as three.js's raycaster gives
 * them, nearest first; the item is the first object up the hit mesh's parents
 * whose `userData.itemId` is set. Items further along the same ray are hidden
 * behind it and are not hit.
 */
export function firstHitItemId(intersections) {
  let object = intersections.length > 0 ? intersections[0].object : null;
  while (object) {
    if (object.userData.itemId !== undefined) {
      return object.userData.itemId;
    }
    object = object.parent;
  }
  return null;
}

/**
 * Whether an item's centre, `rangeM` from the camera, lies behind another
 * item: `intersections` are those of the ray through that centre. The hit's
 * distance decides, because a centre can be empty air (the pin's is) and the
 * ray then hits an item farther away, which hides nothing.
 */
export function isHidden(itemId, rangeM, intersections) {
  const first = firstHitItemId(intersections);
  return first !== null && first !== itemId && intersections[0].distance < rangeM;
}

/** How far around a point `itemAtOrNear` looks for a thin part, in pixels. */
const NEAR_RADIUS_PX = 14;
/**
 * Points on two rings around a tap, the inner ones first, close enough
 * together that an upright or lying bar 5 px wide meets at least one of them
 * wherever it runs within the radius. The inner ring is turned by half a step
 * to even out the gaps.
 */
const NEAR_OFFSETS = [NEAR_RADIUS_PX / 2, NEAR_RADIUS_PX].flatMap((r, ring) =>
  Array.from({ length: 8 }, (_, i) => {
    const angle = ((i + (ring === 0 ? 0.5 : 0)) * Math.PI) / 4;
    return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
  }),
);

/**
 * The item under a point, or, when there is none, the first one found close
 * around it; null on open floor. `cast` gives the item id at a screen point,
 * or null. This makes thin parts (the pin's post, the gaps in the model's
 * knot) hittable far from the item's centre.
 */
export function itemAtOrNear(point, cast) {
  const exact = cast(point);
  if (exact !== null) {
    return exact;
  }
  for (const o of NEAR_OFFSETS) {
    const id = cast({ x: point.x + o.x, y: point.y + o.y });
    if (id !== null) {
      return id;
    }
  }
  return null;
}

/**
 * Whether every finger starts on the item: each finger is `{ x, y, onItem? }`,
 * `onItem` from a ray against the item's meshes, otherwise it must lie within
 * the two-finger disc around the item's centre.
 */
export function fingersStartOnItem(item, fingers, minRadiusPx) {
  return fingers.every((f) => onItem(item, f, f.onItem, minRadiusPx));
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
