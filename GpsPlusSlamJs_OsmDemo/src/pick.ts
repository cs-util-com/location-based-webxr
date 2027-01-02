/**
 * What a click in the 3D view selects (W12).
 *
 * WHY THIS IS ITS OWN MODULE. Picking used to be four lines inside
 * `BuildingView` answering one question — which cell is under the pointer. W12
 * makes it answer "which *thing*", and the moment there are two kinds of answer
 * there is a precedence question, a nearest-hit question and a
 * what-happens-over-a-building question, none of which can be tested through a
 * class that needs a `WebGLRenderer`.
 *
 * So the raycast stays in the view and the DECISION lives here — the same split
 * this repo already uses for worker and shader logic: keep the judgement in a
 * pure module that the device layer thinly wraps.
 *
 * THE INVARIANT W12 MUST NOT UNDO: buildings are not selectable. `building-view`
 * excluded them deliberately, because hitting a building should not silently
 * select the cell behind it as though the building had been chosen.
 *
 * **STAGE 4 CHANGED HOW THAT INVARIANT IS HELD, NOT WHAT IT SAYS** (DEC-R11-17).
 * Ordering an agent needs a destination, and there was nothing to click: the
 * ground was absent from the raycast set by construction and the affordance grid
 * is off by default, so a click on open ground resolved to nothing. The ground
 * now joins the set as the COARSEST claim, and buildings join it as **blockers**
 * (never selected, and never transparent to the ground behind them). A building
 * interior is unreachable, so the answer is the SPOT on the building, as what it
 * is, and the planner ends the route at its foot (`agent-route.ts`).
 *
 * @see pick.ts.md
 */

import type { TransferableMesh } from "./worker/protocol.js";

/** A POI marker, as it crosses the worker boundary. */
type PoiMarker = TransferableMesh["poi"][number];

/**
 * One raycast hit, reduced to what the decision needs.
 *
 * Deliberately NOT `THREE.Intersection`: this module must be constructible in a
 * test without a renderer, and the three fields below are the whole of what the
 * decision reads.
 */
export interface PickCandidate {
  readonly distance: number;
  /**
   * `number | null` in three's own types — null when the object is unindexed.
   *
   * `| undefined` is spelled out as well as the `?`, because
   * `exactOptionalPropertyTypes` is on: without it, a caller mapping from a real
   * `Intersection` cannot pass the field through, since three declares it as
   * possibly-`undefined` rather than as optional.
   */
  readonly faceIndex?: number | null | undefined;
  /**
   * Which instance of an `InstancedMesh` was hit (W7).
   *
   * `number | undefined` in three's own types — absent for every hit on a
   * non-instanced object, which includes the cell grid sharing this raycast set.
   * Spelled out as `| undefined` as well as `?` for the same
   * `exactOptionalPropertyTypes` reason as `faceIndex`.
   */
  readonly instanceId?: number | null | undefined;
  /**
   * Where the ray met the object, in SCENE coordinates (W-stage 4).
   *
   * Read to answer "where": for the ground, a building, and to tell a region
   * on the ground from one behind a hill. Optional because this module is fed a
   * hand-reduced shape at the boundary: a ground or building hit that somehow
   * arrives without one is skipped rather than turned into a route request for
   * `undefined`.
   */
  readonly point?: ScenePoint | undefined;
  readonly userData: Record<string, unknown>;
}

/** A point in the scene's own frame: `x` east, `y` up, `z` SOUTH. */
export interface ScenePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A spot the agent can be sent to. */
export type PlacePick =
  /**
   * Open ground — a place rather than a thing (DEC-R11-17).
   *
   * IT CARRIES SCENE COORDINATES, NOT `LatLng`, and that is deliberate: this
   * module must stay constructible without an ENU frame, and the frame lives on
   * the page next to the scene anchor. Converting here would need a second copy
   * of the frame, which goes stale exactly when the anchor is re-taken.
   */
  | { readonly kind: "ground"; readonly point: ScenePoint }
  /** A spot ON a building or wall: the agent goes to the ground at its foot. */
  | { readonly kind: "building"; readonly point: ScenePoint };

/** What the user selected. */
export type Pick =
  | { readonly kind: "cell"; readonly cell: string }
  | { readonly kind: "poi"; readonly marker: PoiMarker }
  | {
      readonly kind: "region";
      readonly region: string;
      /** The spot clicked in it; absent where no ground is drawn. */
      readonly order?: PlacePick;
    }
  | PlacePick;

/**
 * How far under the ground hit a region's own hit may lie and still be the
 * region ON that ground, metres of height. The slab follows the ground with
 * fewer points, so it dips under it in places; a region in the valley behind
 * the hill that was clicked lies further down the ray.
 */
const REGION_DIP_M = 1.5;

/**
 * The nearest hit that resolves to something selectable, or `undefined`.
 *
 * SORTED HERE rather than trusting the caller. three's `intersectObjects` does
 * return hits in distance order, but relying on that would make this module's
 * contract depend on a detail of its caller's caller.
 *
 * Distance is the only tie-break BETWEEN PEERS, and that is deliberate. A marker
 * stands on the grid, so a click on a marker hits both — preferring one KIND by
 * rule would make the grid unclickable wherever a marker overlaps it, or markers
 * unclickable altogether.
 *
 * A REGION IS NOT A PEER, and it is the one exception (DEC-R7b-3a). A region is
 * a flood fill OVER cells, so its slab covers every cell inside it by
 * construction — the overlap is total rather than incidental, which is exactly
 * the case the distance rule handles badly. The finer claim wins: a region is
 * resolved only when no cell and no marker was hit.
 *
 * Relying on the 4 cm the layer ladder puts between them would work from
 * overhead and fail at a grazing angle, where the slab in front of a cell is
 * nearer. That is a bug that appears only at certain camera angles, which is the
 * class this round already spent a session diagnosing.
 *
 * An unidentifiable hit is SKIPPED, not fatal: the click keeps looking behind
 * it. Selecting nothing because an unselectable object was in front reads as a
 * dead control, which is the defect this demo already had once with a
 * non-interactive tooltip.
 */
export function resolvePick(
  hits: readonly PickCandidate[],
  cellForTriangle: readonly string[],
): Pick | undefined {
  let region: { id: string; point: ScenePoint | undefined } | undefined;
  /**
   * The place clicked, remembered rather than returned: the sharper claims may
   * still follow. It does not compete with a region. A region is a flood fill
   * hundreds of metres across, and the areas blanket everything near the user
   * at the demo's opening view: if the region won alone the agent could never
   * be ordered there, and if the ground won alone a click on a drawn area said
   * nothing about it. So a region on the ground answers with both.
   */
  let place: PlacePick | undefined;
  for (const hit of [...hits].sort((a, b) => a.distance - b.distance)) {
    // A BLOCKER, AND THE LOOP STOPS HERE (DEC-R11-17). Reached only once
    // everything nearer has already answered, so a marker against a facade and
    // a region slab in front of a building both still resolve — what cannot
    // happen is picking the ground BEHIND the thing the user clicked. With no
    // ground in front of it, the spot on the building itself is the place.
    if (hit.userData["solid"] === true) {
      if (hit.point !== undefined) {
        place ??= { kind: "building", point: hit.point };
      }
      break;
    }
    // Remembered, not returned: the nearest region is the answer only if no cell
    // or marker turns up behind it. See the header.
    const regionId = hit.userData["regionId"];
    if (typeof regionId === "string" && regionId !== "") {
      region ??= { id: regionId, point: hit.point };
      continue;
    }
    // POI MARKERS ARE INSTANCED (W7), so the identity is no longer on the
    // object — one `InstancedMesh` carries every marker and the hit's
    // `instanceId` selects one. Structurally identical to the cell grid's
    // `faceIndex -> cellForTriangle`, and it fails the same way: a lookup miss
    // means the table and the geometry have drifted, and answering from a
    // drifted table opens the details panel on a confidently wrong place.
    const markers = hit.userData["poiInstances"];
    if (Array.isArray(markers)) {
      const instance = hit.instanceId;
      if (instance === undefined || instance === null) continue;
      const marker = (markers as PoiMarker[])[instance];
      if (marker === undefined) continue;
      return { kind: "poi", marker };
    }
    if (hit.userData["ground"] === true) {
      // Remembered, never returned here: a cell or a marker behind it is a
      // sharper claim and still wins. A hit without a point is skipped rather
      // than defaulted — a destination at the origin would be a confidently
      // wrong place, which this module already refuses elsewhere.
      if (hit.point !== undefined) {
        place ??= { kind: "ground", point: hit.point };
      }
      continue;
    }
    if (hit.userData["cellGrid"] !== true) continue;
    // `faceIndex` IS the triangle index for an indexed BufferGeometry, which is
    // what `cellForTriangle` is keyed on — built in the same pass as the
    // geometry so the two cannot drift.
    const face = hit.faceIndex;
    if (face === undefined || face === null) continue;
    const cell = cellForTriangle[face];
    // A miss means the lookup and the geometry HAVE drifted, and a drifted
    // lookup opens the details panel on a confidently wrong cell — worse than
    // opening nothing. The H3 ragged-boundary fix landed for this exact class.
    if (cell === undefined) continue;
    return { kind: "cell", cell };
  }
  if (region === undefined) return place;
  const behindTheGround =
    place?.kind === "ground" &&
    region.point !== undefined &&
    place.point.y - region.point.y > REGION_DIP_M;
  if (behindTheGround) return place;
  return {
    kind: "region",
    region: region.id,
    ...(place === undefined ? {} : { order: place }),
  };
}
