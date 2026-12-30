/**
 * One row per drawable mesh layer — what it builds, and what it counts.
 *
 * WHY THIS EXISTS. `BuildingView.render` was a branch per layer: one to
 * decide whether to draw it, and one ternary per counter to zero its
 * contribution when it was off. That is two edits in two places for every new
 * layer, and it had reached complexity 21 with three layers on the board.
 * POIs, roads, area slabs and filled regions are four more, so the branchy
 * form was going to be rewritten anyway - the table form keeps complexity
 * bounded as layers grow.
 *
 * WHAT THE TABLE BUYS BEYOND TIDINESS. The per-layer work was always the same four
 * steps — is it on, does it have anything, build it, count it — but written out
 * longhand each time, so nothing could check that a layer had all four. A row either
 * exists or it does not, and `mesh-layers.test.ts` asserts the set of rows equals
 * `DRAWN_BY_MESH`. **A layer missing from the table draws nothing, counts nothing
 * and throws nothing** — indistinguishable from a layer whose data was empty. That
 * is the same silent-absence shape as the shader outage, so it gets a real
 * assertion rather than a comment.
 *
 * WHY THE ROWS BUILD `three` OBJECTS DIRECTLY, unlike `sky-gradient.ts` which stops
 * at pixels. That split exists where there is ARITHMETIC worth proving without a
 * GPU — a colour ramp can be upside down or non-monotonic and still look
 * deliberate. Wrapping a `Float32Array` the worker already validated in a
 * `BufferGeometry` has no such arithmetic; the parts here that can be wrong are
 * coverage, defaults, counters and the ground lift, and all four are asserted
 * without a WebGL context. three's geometry and material classes are plain JS and
 * construct fine in vitest.
 *
 * @see mesh-layers.ts.md
 */

import * as THREE from "three";
import { markArShadowCaster } from "./ar-sun-shadow.js";
import {
  POI_FALLBACK_MODEL,
  poiModelFor,
  resolvePoiPlacement,
  type MeshData,
  type PoiHostLayer,
  type PoiModel,
  type PoiPlacement,
} from "osm-h3";
// The buildings', trees' and roads' three.js objects, and the geometry wrapper
// every layer here shares, come from the library: the globe draws the same
// city.
import {
  buildingObjects,
  geometryFrom,
  modelGeometry,
  modelMaterial,
  roadObjects,
  streetFurnitureObjects,
  treeObjects,
  type TreeForm,
  type LookMix,
  type LookObjectOptions,
  type TreeObjectOptions,
  type WallWindows,
} from "osm-h3/three";

import { RENDER_ORDER, groundLift } from "./layer-order.js";
import type { LayerSet } from "./layers.js";
import { PLATE_COLOUR } from "./surface-colours.js";
import { areaLookObject } from "./variants/area-looks.js";
import type { VariantChoice } from "./variants/choice.js";
import { pieceObjects } from "./variants/piece-objects.js";
import type { LookMarker } from "./variants/pieces.js";
import { roofDetailObjects } from "./variants/roof-objects.js";
import type { TransferableMesh } from "./worker/protocol.js";

/**
 * The layers whose geometry comes out of the worker's mesh.
 *
 * The rest of `ALL_LAYERS` is drawn by other means — `cells` and `areas` are the
 * affordance overlays built by `cell-mesh.ts`. (`terrainDebug` used to be listed
 * here too; since W6 the height ramp is a ground MODE rather than a layer, and
 * `ALL_LAYERS` holds only things that are in the world.) This constant is the declared truth the
 * table is checked against, so adding a builder means adding its id HERE and the
 * test tells you the row is missing. That is not hypothetical: adding `poi` here
 * before writing its row turned the coverage test red, which is the guard working.
 */
export const DRAWN_BY_MESH = [
  "buildings",
  "trees",
  "furniture",
  "plates",
  "poi",
  "roads",
  "areas",
] as const;

/** Not exported: nothing outside this module needs to name it, and knip is right
 * to say so. It is reachable through `MeshLayerDescriptor["layer"]` if that ever
 * changes. */
type MeshLayerKind = (typeof DRAWN_BY_MESH)[number];

/**
 * Which of the mesh layers to draw.
 *
 * Partial on purpose: an omitted layer DRAWS (W9). It used to fall back to a
 * per-row `defaultOn` flag that reproduced the picture the demo shipped with,
 * which was a migration guarantee — and the migration is over.
 */
export type MeshLayers = Partial<Record<MeshLayerKind, boolean>>;

export interface BuildingStats {
  readonly volumes: number;
  readonly parts: number;
  readonly triangles: number;
  readonly guessedHeights: number;
  /** Roofs generated from the bounding rectangle rather than exactly. */
  readonly approximateRoofs: number;
  /** Roofs the library invented for buildings mapped without a roof shape. */
  readonly inventedRoofCount: number;
  /**
   * Solid barriers drawn (DEC-R11-2).
   *
   * Reported for the same reason the plate count is, and one more: DEC-R11-11
   * draws barriers with the buildings under no toggle and no distinct colour,
   * so nothing on screen distinguishes "this site has no walls" from "the
   * barrier builder produced nothing".
   */
  readonly barriers: number;
  readonly trees: number;
  /** Street lamps and bollards built (the `furniture` layer); the cut
   * decides how many of them are drawn in a given frame. */
  readonly furniture: number;
  /** Ground areas drawn. Reported because a silent 0 is the failure mode. */
  readonly plates: number;
  /** Their merged triangle count — a non-zero plate count with zero triangles
   * is a distinct failure from no plates at all, and only the pair tells them
   * apart. */
  readonly plateTriangles: number;
  /** POI markers drawn (W12). */
  readonly poi: number;
  /** Merged affordance regions drawn as slabs (W14). */
  readonly areas: number;
  /** Road ways drawn (W13). */
  readonly roads: number;
  /** Their merged triangle count — the same built-versus-drawn pair as plates. */
  readonly roadTriangles: number;
}

/**
 * Every counter at zero.
 *
 * The base for every result, so a layer that is off simply never overwrites its
 * own fields. That is the mechanism replacing eight `wantX ? n : 0` ternaries, and
 * it is also why the stats object is always fully populated: a missing key reads as
 * `undefined` in the status line and silently satisfies `toBeGreaterThan`.
 */
const NO_STATS: BuildingStats = {
  volumes: 0,
  parts: 0,
  triangles: 0,
  guessedHeights: 0,
  approximateRoofs: 0,
  inventedRoofCount: 0,
  barriers: 0,
  trees: 0,
  furniture: 0,
  plates: 0,
  plateTriangles: 0,
  poi: 0,
  areas: 0,
  roads: 0,
  roadTriangles: 0,
};

/**
 * What a layer needs beyond the mesh itself.
 *
 * Exists for exactly one reason: W14's region slabs are coloured by
 * `medianScore`, and **the 2D map and the 3D view must never be able to disagree
 * about what a score looks like.** The demo owns one `fixedScale`/`heatColour`
 * pair, both views read it, and it is handed in here rather than reimplemented —
 * a second colour function would be a second source of truth for the same
 * question, which is the whole reason the store exists.
 */
export interface MeshLayerContext {
  /** The 2D map's colour for a score, as a packed `0xrrggbb`. */
  readonly colourForScore: (score: number) => number;
  /**
   * Which host layers are actually being DRAWN (DEC-S1).
   *
   * WHY IT TRAVELS ON THE CONTEXT RATHER THAN AS A `build` PARAMETER. This
   * interface exists for exactly this — what a layer needs beyond the mesh
   * itself — and it is already how the `areas` row gets the one shared
   * `colourForScore` instead of re-deriving it. Widening `build` would touch
   * all six rows for the benefit of one.
   *
   * WHY THE POI ROW NEEDS IT AT ALL. A marker whose feature is already drawn
   * moves onto it or gives way to it, and "already drawn" depends on which
   * layers are on — `plates` is off by default (DEC-R7b-5). Resolving that in
   * the worker would read a stale layer set, because a toggle rebuilds from the
   * cached payload and never re-runs it.
   */
  readonly drawnHostLayers: ReadonlySet<PoiHostLayer>;
  /**
   * The landuse plates' colour, `0xrrggbb`: the scheme of the mesh being
   * drawn. Absent means {@link PLATE_COLOUR}, today's.
   */
  readonly plateColour?: number;
  /**
   * How every mapped tree is drawn (`?treeform=`, a read-only boot knob in
   * `woods-readout.ts`, trunks without it). Absent means the library's
   * default, the crown-only form.
   */
  readonly treeForm?: TreeForm;
  /**
   * The look mix of a time-of-day build (`look-choice.ts`): buildings and
   * roads draw their baked looks mixed by its uniform. Absent for a fixed
   * scheme (and set by `drawMeshLayers`, never by a caller's context).
   */
  readonly looks?: LookMix;
  /** The looks on trial (`variants/choice.ts`); absent draws none. */
  readonly variants?: VariantChoice;
  /** Where the sun stands, kept current, for a look lit by it. */
  readonly sunDirection?: { readonly value: THREE.Vector3 };
  /** Asks for another frame soon, for a look that moves. */
  readonly keepMoving?: () => void;
  /** The windows to draw on the buildings (`city-windows.ts`), if any. */
  readonly windows?: WallWindows;
}

/**
 * The `userData` flag on every landuse plate mesh: what a change of look
 * finds to recolour without a rebuild.
 */
export const LANDUSE_PLATE_TAG = "landusePlate";

/** The library's options for buildings and roads: the look mix, when one is drawn. */
function lookOptions(context: MeshLayerContext): LookObjectOptions {
  return context.looks === undefined ? {} : { looks: context.looks };
}

/** The library's tree options for a context: no form, no option. */
function treeOptions(context: MeshLayerContext): TreeObjectOptions {
  return context.treeForm === undefined ? {} : { form: context.treeForm };
}

/**
 * The fallback context.
 *
 * A VISIBLY WRONG magenta rather than a plausible grey, because the only way to
 * reach it is for a caller to forget the real scale — and a plausible colour
 * would make that mistake look like a design choice. The same reasoning as
 * `NO_DATA_RGB` in `height-ramp.ts`.
 */
export const NEUTRAL_CONTEXT: MeshLayerContext = {
  colourForScore: () => 0xff00ff,
  // EMPTY, which means every marker stays at its node. That is the safe
  // default: a caller that forgot the real context gets markers where the data
  // puts them, rather than markers silently deleted or moved onto roofs.
  drawnHostLayers: new Set(),
};

/** What one drawable layer contributes to the scene and to the status line. */
export interface MeshLayerDescriptor {
  readonly layer: MeshLayerKind;
  /**
   * What one set of its objects covers (`city-parts.ts`).
   * - `part`: one map cell's part; a new part leaves the others' alone.
   * - `joined`: every drawn part together. One instanced mesh per model is
   *   one draw, and a mesh per cell and model would multiply the draws by the
   *   number of cells.
   * - `pass`: the scoring pass, which no cell owns.
   */
  readonly scope: "part" | "joined" | "pass";
  /** Objects to add to the scene. Empty when the layer has nothing to draw. */
  build(mesh: TransferableMesh, context: MeshLayerContext): THREE.Object3D[];
  /** The counters this layer owns, supplied only when it is drawn. */
  counters(mesh: TransferableMesh): Partial<BuildingStats>;
}

/**
 * Where a POI marker's pin stands, from its ENU placement.
 *
 * The same `+y` north to `-z` north reflection the tree instances get from
 * `packInstances`, and it fails the same silent way: a marker 50 m north of a
 * shop renders 50 m south of it, labelled correctly, looking like a data error
 * rather than a frame error. The pin is a cone standing ON the ground, so its
 * centre sits half its height up.
 *
 * Trees no longer have a counterpart to this (W6): they are instanced, and
 * `packInstances` applies the reflection inside the package where its test
 * lives, so the demo has one fewer place to get the frame wrong.
 */
export function poiMarkerPosition(
  marker: TransferableMesh["poi"][number],
  /**
   * A lift for a marker whose geometry is not based at `y = 0`.
   *
   * NOTHING PASSES ONE ANY MORE, and that is the point. It existed for the
   * fallback CONE, which was centred on its origin and therefore needed half its
   * height added; DEC-S19 replaced that cone with a model built on the shared
   * column, base at zero like every other. So the sampled ground height is now
   * the answer for every marker in the scene, and "the base is at zero" is a
   * contract the models satisfy rather than a number to look up.
   *
   * Kept as an optional parameter rather than deleted because stage 1 floats a
   * symbol above a building's roof, which is exactly this: a marker placed
   * somewhere other than the ground under it.
   */
  liftM = 0,
): [x: number, y: number, z: number] {
  return [marker.position.x, marker.groundHeightM + liftM, -marker.position.y];
}

/*
 * The FALLBACK marker for the long tail — now built in the package (DEC-S19).
 *
 * IT WAS A 6 m ORANGE CONE HERE, and the symbol port is what made that wrong.
 * With every known kind at ~2.5 m, the marker meaning "we do not know what this
 * is" would have been 2.4x taller than every marker that does know — and it is
 * the most numerous marker in the scene, ~650 kinds against 50.
 *
 * It is the shared column with a plain neutral cap where a symbol would go, so
 * it is a member of the family that is visibly missing its payload. Built in
 * `poi-models.ts` rather than here, because that is where the column lives and
 * two definitions of one shape is how they drift.
 */

/**
 * Per-kind geometry and material, built once and shared by every instance.
 *
 * CACHED ACROSS RENDERS, and that is the reason W7 had to land before Stage 2:
 * fifty kinds means up to fifty `InstancedMesh` objects per publish, and
 * rebuilding their geometry each time would be exactly the per-publish
 * allocation instancing removed — fifty times over.
 *
 * Everything in here is BORROWED by the scene (`sharedResources`), so
 * `city-parts.ts` must not dispose it when a part or a joined set goes.
 */
const modelResources = new Map<
  string,
  { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
>();

function resourcesFor(
  model: PoiModel,
  /**
   * Take the SYMBOL alone rather than the whole marker (DEC-S16).
   *
   * A hosted marker draws its symbol over a roof with no column under it, which
   * is a different geometry from the same kind at its node — so it needs its own
   * cache entry and its own `InstancedMesh`. Falls back to the full mesh when a
   * model has no symbol, which is every family-L kind.
   */
  symbolOnly = false,
): {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
} {
  const source = (symbolOnly ? model.symbol : undefined) ?? model.mesh;
  const cacheKey = source === model.mesh ? model.kind : `${model.kind}@symbol`;
  const cached = modelResources.get(cacheKey);
  if (cached !== undefined) return cached;
  const built = {
    geometry: modelGeometry(source, model.colour),
    material: modelMaterial(),
  };
  modelResources.set(cacheKey, built);
  return built;
}

/** Whether a look on trial draws this marker in place of its model. */
const hasPieces = (
  marker: LookMarker,
): marker is LookMarker & Required<Pick<LookMarker, "pieces">> =>
  marker.pieces !== undefined;

/**
 * Triangles across a layer's chunks (W20).
 *
 * The status line reports what was DRAWN, and after chunking that is a sum
 * rather than a field. Written once because three layers need it and three
 * copies of a reduce is three chances for one to be forgotten when a layer is
 * added — which is the same shape as the missing-row failure the table exists
 * to prevent.
 */
function totalTriangles(chunks: readonly { mesh: MeshData }[]): number {
  return chunks.reduce((sum, chunk) => sum + chunk.mesh.triangleCount, 0);
}

/**
 * The table. Order here is construction order only — `layer-order.ts` owns the
 * vertical ladder, and paint order at ground level follows from it.
 */
export const MESH_LAYERS: readonly MeshLayerDescriptor[] = [
  {
    layer: "buildings",
    scope: "part",
    // ONE MESH PER CHUNK. Each is frustum-culled on its own, which one
    // merged city could not be — see `chunk-meshes.ts`.
    //
    // A MATERIAL PER CHUNK, and deliberately so — this said "the material is
    // shared across chunks" until it was noticed that the constructor is
    // inside the `.map()`. Identical materials share one compiled program in
    // three, so the cost is a small object per chunk and never a draw call.
    // Hoisting it to a module constant is NOT a free improvement:
    // `city-parts.ts` skips the disposal of a child wholesale when
    // `sharedResources` is set, so a hoisted material is either disposed on the first refresh or drags the chunk's
    // owned geometry into a leak. `mesh-layers.test.ts` pins the pairing.
    // The library's `buildingObjects` (osm-h3/three): one mesh per
    // chunk, a material per chunk, white plus vertex colours, single-sided,
    // flat, roughness 0.55, `userData.solid` for picking and the material's
    // `neutralSurface` for the noon brightening. Its header carries why.
    build: (mesh, context) => [
      ...buildingObjects(mesh.buildings, {
        ...lookOptions(context),
        ...(context.windows === undefined ? {} : { windows: context.windows }),
      }),
      ...roofDetailObjects(mesh.roofDetails),
    ],
    counters: (mesh) => ({
      volumes: mesh.volumes,
      parts: mesh.parts,
      triangles: totalTriangles(mesh.buildings),
      guessedHeights: mesh.guessedHeights,
      approximateRoofs: mesh.approximateRoofs,
      inventedRoofCount: mesh.inventedRoofCount,
      barriers: mesh.barriers,
    }),
  },
  {
    layer: "plates",
    scope: "part",
    build: (mesh, context) =>
      mesh.plates.map((chunk) => {
        const plate = new THREE.Mesh(
          geometryFrom(chunk.mesh),
          new THREE.MeshStandardMaterial({
            // LIGHTER THAN THE GROUND, and that ordering is asserted rather than
            // hoped for — see `surface-colours.ts`. DEC-R6-6 lightened the ground
            // and left this literal behind, which inverted the pair and is half
            // of what the sixth session saw as black polygons (the other and
            // larger half was the inverted winding, fixed in `plates.ts`).
            color: context.plateColour ?? PLATE_COLOUR,
            roughness: 0.85,
            flatShading: true,
            // SINGLE-SIDED. A plate is horizontal with an upward normal by
            // construction, so a back face is never legitimately visible — and
            // culling it means a plate wound the wrong way DISAPPEARS instead of
            // being silently lit from below, which is the failure worth noticing
            // rather than hiding.
            side: THREE.FrontSide,
          }),
        );
        // From the shared ladder, so it cannot be coplanar with roads or grid.
        plate.position.y = groundLift("plates");
        // So a change of look recolours the drawn plates (`city-look.ts`).
        plate.userData[LANDUSE_PLATE_TAG] = true;
        return plate;
      }),
    counters: (mesh) => ({
      plates: mesh.plateCount,
      plateTriangles: totalTriangles(mesh.plates),
    }),
  },
  {
    layer: "trees",
    scope: "joined",
    // The library's `treeObjects`: one instanced mesh per variant on shared,
    // lazily made resources, each flagged `sharedResources` so `city-parts.ts`
    // never disposes them (three.js would silently draw nothing afterwards).
    build: (mesh, context) => treeObjects(mesh.trees, treeOptions(context)),
    counters: (mesh) => ({ trees: mesh.trees.length }),
  },
  {
    layer: "furniture",
    scope: "joined",
    // The library's `streetFurnitureObjects`: mapped lamps and bollards, one instanced mesh per model on shared
    // resources, each tagged `cityLayer: "furniture"` (hidden in AR by
    // `showFurniture`), drawing only the items within 80 m of the camera.
    build: (mesh) => streetFurnitureObjects(mesh.furniture),
    counters: (mesh) => ({ furniture: mesh.furniture.length }),
  },
  {
    layer: "areas",
    scope: "pass",
    build: (mesh, context) =>
      mesh.regions
        .filter((slab) => slab.mesh.triangleCount > 0)
        .map((slab) => {
          const look = context.variants?.areas ?? 0;
          if (look > 0 && slab.tiles !== undefined) {
            return areaLookObject(
              look,
              { id: slab.id, tiles: slab.tiles },
              context.colourForScore(slab.medianScore),
              context,
            );
          }
          const object = new THREE.Mesh(
            geometryFrom(slab.mesh),
            new THREE.MeshStandardMaterial({
              // THE SAME COLOUR THE MAP DRAWS, through the same function. A
              // region that reads as "good" in 2D and "poor" in 3D is the exact
              // cross-view disagreement the store was introduced to prevent.
              color: context.colourForScore(slab.medianScore),
              // EMISSIVE FROM THE SAME SCORE COLOUR, at the same weight the cell
              // grid uses. A slab and the cells inside it are the same claim at
              // two grains, so a slab lit and a grid self-lit would have made
              // them disagree about their own value under the same sun.
              //
              // Cheap here where it needed a shader patch on the grid: a slab is
              // ONE colour, so `emissive` — which is a uniform — can just carry
              // it, while the grid's colour is per-vertex and never reaches
              // `emissive` through `vertexColors`.
              emissive: context.colourForScore(slab.medianScore),
              emissiveIntensity: 0.5,
              // 0.8 -> 0.25, matching the grid (DEC-S1). A region was the one
              // score-coloured surface with no specular at all, which read as a
              // duller cousin of the cells rather than as a coarser claim.
              roughness: 0.25,
              flatShading: true,
              transparent: true,
              // Translucent so the ground and the buildings inside a region stay
              // readable through it — a region is a claim ABOUT the ground, not
              // a replacement for it. Deliberately NOT raised to the grid's 0.8:
              // a slab covers far more ground than a cell does, and DEC-S1's
              // trade — hiding the surface beneath — is only bearable because
              // the grid's coverage is a ~326 m disc.
              opacity: 0.55,
              // PAIRED WITH `transparent`, which it was not (DEC-R7b-7).
              // three's default is `depthWrite: true`, so this translucent
              // surface was writing depth and occluding transparent geometry
              // drawn after it — which is what "the alpha breaks from some
              // angles" was. The cell grid gets this right in `building-view.ts`
              // and the slab simply never did.
              depthWrite: false,
              // `FrontSide` now the walls are gone (DEC-R7b-7a): there is no
              // self-blending geometry left to sort against, and a two-sided
              // translucent surface blends against its own far face.
              side: THREE.FrontSide,
            }),
          );
          object.position.y = groundLift("areas");
          // THE ID A CLICK RESOLVES TO (DEC-R7b-3a). `building-view.ts` adds
          // every object carrying this key to the raycast set, so the marker and
          // the membership are one fact rather than two that can disagree.
          object.userData["regionId"] = slab.id;
          // AFTER the opaque world, before nothing in particular. With
          // `depthWrite` off, a transparent surface is at the mercy of three's
          // default sort, which orders by distance and knows nothing about which
          // of two overlapping claims is the coarser one. An explicit order is
          // the only way the grid and the slabs composite the same way from
          // every camera; there was none anywhere in the demo before this.
          object.renderOrder = RENDER_ORDER.areas;
          return object;
        }),
    counters: (mesh) => ({ areas: mesh.regions.length }),
  },
  {
    layer: "roads",
    scope: "part",
    // The library's `roadObjects` (the globe draws the same roads): WHITE plus
    // VERTEX COLOURS (W23; the class and surface palette is per vertex and
    // contrast-checked against the ground for the whole palette by
    // `feature-colours.test.ts`, DEC-R2-13's measurement), OPAQUE (DEC-R2-13:
    // the disc at each vertex overlaps its quads, which translucent would
    // double-blend into a blob at every junction), SINGLE-SIDED, flat, rough,
    // the noon brightening's target. Its header carries why. The LIFT is this
    // demo's own ladder, so a road is never coplanar with a plate or the grid.
    build: (mesh, context) =>
      roadObjects(mesh.roads, lookOptions(context)).map((ribbon) => {
        ribbon.position.y = groundLift("roads");
        return ribbon;
      }),
    counters: (mesh) => ({
      roads: mesh.roadCount,
      roadTriangles: totalTriangles(mesh.roads),
    }),
  },
  {
    layer: "poi",
    scope: "joined",
    build: (mesh, context) => {
      if (mesh.poi.length === 0) return [];
      // THE LOOKS ON TRIAL draw their markers themselves (`variants/`).
      const inLooks = mesh.poi.filter(hasPieces);
      const plain =
        inLooks.length === 0
          ? mesh.poi
          : mesh.poi.filter((marker) => !hasPieces(marker));
      // WHERE EACH MARKER ACTUALLY GOES (DEC-S1, DEC-S2), resolved HERE because
      // this is the only place that has both the payload and the layers being
      // drawn. The worker collected the candidates; this picks between them.
      const placements = plain.map((marker) =>
        resolvePoiPlacement(marker, context.drawnHostLayers),
      );
      // ONE InstancedMesh PER KIND — W7 made it instanced, W19 gave each kind
      // its own model. Grouping first is what keeps fifty models a handful of
      // draw calls rather than one per marker, and it is why W7 had to land
      // before Stage 2 rather than after it.
      //
      // THE FALLBACK SHARES ONE BUCKET, keyed by the empty string. Fifty kinds
      // are modelled and roughly 650 are not, so the long tail is the common
      // case: giving it a bucket per kind would be 650 draw calls for the
      // markers that look identical anyway.
      // TWO BUCKETS PER HOSTED KIND, not one. A marker on a roof draws the
      // SYMBOL alone and a marker at its node draws the whole marker, and those
      // are different geometries — so they cannot share an InstancedMesh even
      // though they share a kind. The suffix keeps them apart in one map rather
      // than needing a second one.
      const byBucket = new Map<
        string,
        { marker: TransferableMesh["poi"][number]; placement: PoiPlacement }[]
      >();
      plain.forEach((marker, index) => {
        const placement = placements[index] as PoiPlacement;
        // SUPPRESSED MARKERS ARE NOT DRAWN AT ALL — the area under them already
        // says what they say. They stay in `mesh.poi` and in the counters,
        // because the feature is still there and still worth counting; only the
        // geometry goes.
        if (placement.at === "suppressed") return;
        const model = poiModelFor(marker.kind);
        const onHost = placement.at === "host" && model?.symbol !== undefined;
        const bucket =
          model === undefined ? "" : `${marker.kind}${onHost ? "@host" : ""}`;
        const list = byBucket.get(bucket) ?? [];
        list.push({ marker, placement });
        byBucket.set(bucket, list);
      });

      const objects: THREE.Object3D[] = [];
      const matrix = new THREE.Matrix4();
      for (const [bucket, entries] of byBucket) {
        const onHost = bucket.endsWith("@host");
        const kind = onHost ? bucket.slice(0, -"@host".length) : bucket;
        const model = kind === "" ? undefined : poiModelFor(kind);
        const markers = entries.map((entry) => entry.marker);
        // THE SYMBOL ALONE ON A HOST, the whole marker at a node. Same kind, two
        // geometries — a column standing on a roof would be a marker growing out
        // of a building, which is the thing this change exists to stop drawing.
        const { geometry, material } = resourcesFor(
          model ?? POI_FALLBACK_MODEL,
          onHost,
        );
        const pins = new THREE.InstancedMesh(
          geometry,
          material,
          markers.length,
        );
        // NO OFFSET FOR ANYTHING NOW. Every model is built with its base at
        // y = 0 by contract, and the fallback is a model too rather than a
        // cone centred on its origin - so the sampled ground height IS the
        // answer for every marker in the scene.
        //
        // COMPOSE, NOT `makeTranslation`. This was a translation alone, which
        // meant every bench in the city faced exactly the same direction — at
        // street level a far louder repetition cue than any difference between
        // two models of the same kind. The yaw and the scale are computed in
        // the package from the feature key (`poi.ts`), so they are stable
        // across the republish that happens on every move; this is only the
        // application of them, exactly as the `trees` builder above already
        // does.
        const position = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const up = new THREE.Vector3(0, 1, 0);
        entries.forEach(({ marker, placement }, i) => {
          if (placement.at === "host") {
            // OVER THE HOST'S CENTROID, not the marker's node — and the ENU→
            // scene reflection is applied here rather than in the package, the
            // same way `poiMarkerPosition` does it for a node. `host.y` is ENU
            // NORTH; `-host.y` is the scene's z.
            position.set(
              placement.host.x,
              placement.host.topM + placement.liftM,
              -placement.host.y,
            );
            // THE HOST'S SCALE MULTIPLIES THE MARKER'S OWN (DEC-S6). The
            // per-instance jitter still applies — two cafés on two roofs should
            // not be identical — and the host term is what keeps a symbol
            // readable over a large building.
            scale.setScalar(marker.scale * placement.scale);
          } else {
            const [x, y, z] = poiMarkerPosition(marker);
            position.set(x, y, z);
            scale.setScalar(marker.scale);
          }
          quaternion.setFromAxisAngle(up, marker.rotationY);
          pins.setMatrixAt(i, matrix.compose(position, quaternion, scale));
        });
        pins.instanceMatrix.needsUpdate = true;
        // THE IDENTITY A PICK READS BACK, an array indexed by instance —
        // instancing collapses N objects onto one, so there is nowhere
        // per-object left to put it. Per BUCKET now, so the array a hit indexes
        // is the array that produced that mesh's matrices.
        //
        // BUILT IN THIS LOOP, with the geometry, and that is the whole
        // guarantee: an index-keyed table assembled anywhere else survives a
        // removal and the next render while pointing at the PREVIOUS working
        // set, which is a panel confidently describing the wrong feature.
        //
        // `sharedResources` tells the scene owner the geometry and material are
        // BORROWED. `city-parts.ts` disposes both for every child it
        // removes, which for a shared resource means the first refresh destroys
        // it and every later frame silently draws nothing — three.js does not
        // throw for a disposed geometry.
        pins.userData = { poiInstances: markers, sharedResources: true };
        // Ground pins cast the AR sun shadow; a symbol on a roof does not (its
        // real building casts the real one). Tagged here, where the placement
        // is known.
        if (!onHost) markArShadowCaster(pins);
        objects.push(pins);
      }
      objects.push(...pieceObjects(inLooks));
      return objects;
    },
    counters: (mesh) => ({ poi: mesh.poi.length }),
  },
];

/**
 * Builds every enabled layer, and the counters describing exactly what was built.
 *
 * The counters describe WHAT WAS DRAWN, not what was available. A status line
 * reporting 400 buildings while the buildings layer is off would be the status line
 * lying about the picture, which is the class of defect the legend and the store
 * exist to prevent.
 */
export function drawMeshLayers(
  mesh: TransferableMesh,
  layers?: MeshLayers,
  /**
   * `drawnHostLayers` is DERIVED HERE, not supplied — it is `layers` restated,
   * and a caller passing its own could disagree with the set that actually
   * gates drawing. So the parameter omits it and the rows receive it.
   */
  context: Omit<
    MeshLayerContext,
    "drawnHostLayers" | "looks"
  > = NEUTRAL_CONTEXT,
  /** The look mix, for a mesh built in looks (a time-of-day build). */
  looks?: LookMix,
  /** The rows to draw; a caller that redraws one layer passes that one. */
  rows: readonly MeshLayerDescriptor[] = MESH_LAYERS,
): { objects: THREE.Object3D[]; stats: BuildingStats } {
  const objects: THREE.Object3D[] = [];
  // THE HOST LAYERS ARE DERIVED FROM THE SAME SET THAT GATES DRAWING two lines
  // below, so "is this layer drawn" cannot give one answer to the loop and a
  // different one to the POI row. Reading the store separately here is exactly
  // what would let them drift.
  const hostAware: MeshLayerContext = {
    ...context,
    ...(looks === undefined ? {} : { looks }),
    drawnHostLayers: new Set(
      (["buildings", "plates"] as const).filter((layer) =>
        drawsLayer(layers, layer),
      ),
    ),
  };
  for (const descriptor of rows) {
    if (!drawsLayer(layers, descriptor.layer)) continue;
    const built = descriptor.build(mesh, hostAware);
    // THE LAYER TAG the city shadows' table reads (`city-shadows.ts`); a
    // builder's own finer tag (the furniture's) is kept.
    for (const object of built)
      object.userData["cityLayer"] ??= descriptor.layer;
    objects.push(...built);
  }
  return { objects, stats: meshLayerStats([mesh], layers, rows) };
}

/**
 * Whether a layer is drawn. AN OMITTED LAYER DRAWS: a layer nobody switched
 * off belongs to the picture.
 */
export function drawsLayer(
  layers: MeshLayers | undefined,
  layer: MeshLayerKind,
): boolean {
  return layers?.[layer] ?? true;
}

/** The counters of the enabled layers, summed over `meshes`. */
export function meshLayerStats(
  meshes: readonly TransferableMesh[],
  layers?: MeshLayers,
  rows: readonly MeshLayerDescriptor[] = MESH_LAYERS,
): BuildingStats {
  const sums = { ...NO_STATS } as Record<keyof BuildingStats, number>;
  for (const descriptor of rows) {
    if (!drawsLayer(layers, descriptor.layer)) continue;
    for (const mesh of meshes) {
      for (const [key, count] of Object.entries(descriptor.counters(mesh))) {
        sums[key as keyof BuildingStats] += count;
      }
    }
  }
  return sums;
}

/**
 * Narrows the registry's full layer set to the mesh layers.
 *
 * Exists so `main.ts` does not hand-list them a second time. It listed them twice
 * before — once to decide whether any mesh layer was wanted, once to build the
 * argument — so adding a layer meant remembering two places, and forgetting one
 * gave a layer that could be toggled in the UI but never drew.
 */
export function meshLayerSelection(layers: LayerSet): MeshLayers {
  return Object.fromEntries(
    MESH_LAYERS.map((descriptor) => [
      descriptor.layer,
      layers[descriptor.layer],
    ]),
  );
}

/** Whether any mesh layer is on — i.e. whether `render` has anything to do. */
export function wantsAnyMeshLayer(layers: LayerSet): boolean {
  return MESH_LAYERS.some((descriptor) => layers[descriptor.layer]);
}

/**
 * The light dialog's sky light on buildings: the building materials (the
 * `aHeight01` geometry, the identity the AR shell swap uses) get the scene's
 * environment as their OWN envMap, at `environmentIntensity × k`. three
 * overwrites a material's `envMapIntensity` with the scene's whenever it has
 * no envMap of its own, so a multiplier alone does nothing (cold review B1).
 * Called every frame: the environment is re-baked (a new texture) on every
 * sun change, and a material holding the old one would draw a disposed
 * texture. `k = 1` or no environment restores three's own path exactly. Only
 * adding or removing the envMap recompiles.
 *
 * @throws RangeError for a multiplier that is not a positive finite number.
 */
export function applyBuildingSkyLight(
  root: THREE.Object3D,
  environment: THREE.Texture | null,
  environmentIntensity: number,
  k: number,
): void {
  if (!(Number.isFinite(k) && k > 0)) {
    throw new RangeError(`sky light must be positive and finite, got ${k}`);
  }
  const own = k === 1 ? null : environment;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry as THREE.BufferGeometry;
    if (geometry.getAttribute("aHeight01") === undefined) return;
    const material = object.material as THREE.Material | THREE.Material[];
    for (const m of Array.isArray(material) ? material : [material]) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      if ((m.envMap === null) !== (own === null)) m.needsUpdate = true;
      m.envMap = own;
      m.envMapIntensity = own === null ? 1 : environmentIntensity * k;
    }
  });
}

/**
 * Sets the colour factor of the NEUTRAL SURFACES (the materials of buildings,
 * roads and placed models, tagged `userData.neutralSurface`) under `root`: the noon
 * brightening (the factor from `surfaceGainAt`). Absolute, so re-applying
 * after a rebuild is idempotent. A mesh wearing a swapped material (the AR
 * shell) is skipped: the tag is on the desktop one.
 */
export function applySurfaceGain(root: THREE.Object3D, gain: number): void {
  if (!(Number.isFinite(gain) && gain > 0)) {
    throw new RangeError(
      `surface gain must be positive and finite, got ${gain}`,
    );
  }
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.Material | THREE.Material[];
    for (const m of Array.isArray(material) ? material : [material]) {
      if (m.userData["neutralSurface"] !== true) continue;
      if (m instanceof THREE.MeshStandardMaterial) m.color.setScalar(gain);
    }
  });
}

/**
 * Shows or hides the STREET FURNITURE under `root` (objects tagged
 * `cityLayer: "furniture"`). Lamps and bollards are not drawn in AR. Its
 * own flag: the furniture is mapped, not invented. A hidden instanced mesh
 * is never rendered, so it never repacks its cut either. Absolute, so
 * re-applying after a rebuild is idempotent.
 */
export function showFurniture(root: THREE.Object3D, visible: boolean): void {
  root.traverse((object) => {
    if (object.userData["cityLayer"] === "furniture") object.visible = visible;
  });
}
