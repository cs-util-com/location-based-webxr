/**
 * Mesh module — OSM features to renderable geometry, as plain typed arrays.
 *
 * Deliberately free of `three`: the package is pure data, so the
 * consumer app turns these buffers into meshes and owns the renderer.
 */

export type { EnuFrame, EnuPoint } from "./enu.js";
export {
  NOMINAL_METRES_PER_DEG_LAT,
  NOMINAL_METRES_PER_DEG_LNG_EQUATOR,
  enuFrameAt,
  isCounterClockwise,
  ringToEnu,
  signedArea2,
} from "./enu.js";

export type { TriangulationResult } from "./triangulate.js";
export {
  dropClosingPoint,
  triangulate,
  triangulatedArea,
} from "./triangulate.js";

export type { BuildingHeights, RoofShape } from "./building-heights.js";
export {
  DEFAULT_BUILDING_HEIGHT_M,
  DEFAULT_LEVEL_HEIGHT_M,
  isBuilding,
  isBuildingPart,
  parseLengthMetres,
  resolveHeights,
} from "./building-heights.js";

export { barrierFootprints } from "./barrier-shape.js";

export type { GateOpenings } from "./barrier-gates.js";
export {
  GATE_GAP_M,
  NO_GATES,
  gateOpenings,
  splitAtGates,
} from "./barrier-gates.js";

export {
  bridgeWaysBeyond,
  streetsBeyond,
  streetsOf,
  waysAtBridges,
  withBridgeDecks,
} from "./bridge-decks.js";
export type { GroundHeights } from "./ground-for.js";

export type { BarrierDimensions, BarrierKind } from "./barriers.js";
export {
  barrierCentrelines,
  barrierKind,
  isSolidBarrier,
  resolveBarrier,
  DEFAULT_BARRIER_HEIGHT_M,
  DEFAULT_CITY_WALL_HEIGHT_M,
  DEFAULT_BARRIER_THICKNESS_M,
} from "./barriers.js";

export type { BarrierColours } from "./barrier-colours.js";
export {
  DEFAULT_BARRIER_COLOURS,
  BARRIER_KIND_RGB,
  BARRIER_MATERIAL_RGB,
  TAGGED_BARRIER_COLOUR_SHARE,
  barrierColour,
} from "./barrier-colours.js";

export type { BarrierVolume, BuildBarriersOptions } from "./barrier-volumes.js";
export { buildBarriers } from "./barrier-volumes.js";

export type { MeshData } from "./mesh-data.js";
export { MeshBuilder } from "./mesh-data.js";
export type { ExtrudeOptions } from "./extrude.js";
export { extrudeBuilding, mergeMeshes } from "./extrude.js";
export type { ExtrudedBuilding } from "./extrude.js";

export type { RoofMesh, RoofOptions } from "./roof.js";
export { buildRoof } from "./roof.js";

export type {
  BuildBuildingsOptions,
  BuildingVolume,
  SolidFootprint,
} from "./buildings.js";
export { buildBuildings, solidBuildingFootprints } from "./buildings.js";

export type { RoadColours, Rgb } from "./feature-colours.js";
export {
  DEFAULT_ROAD_COLOURS,
  DEFAULT_ROAD_RGB,
  REFERENCE_GROUND_RGB,
  allRoadColours,
  channelDistance,
  luma,
  parseOsmColour,
  roadColour,
} from "./feature-colours.js";

export type { BuildingColours, PaletteColours } from "./building-palette.js";
export {
  DEFAULT_PALETTE_COLOURS,
  FLAT_ROOF_TONES,
  PITCHED_ROOF_TONES,
  WALL_TONES,
  allPaletteColours,
  seededBuildingColours,
} from "./building-palette.js";

export type { LookColourDecode, LookPaint, MeshChunk } from "./chunk-meshes.js";
export {
  CHUNK_SIZE_M,
  chunkKeyFor,
  chunkMeshes,
  decodeLookColours,
  LOOK_COLOUR_DECODE,
  linearChunkColours,
  meshCentroidEnu,
} from "./chunk-meshes.js";

export { linearToSrgb, srgbToLinear } from "./srgb.js";
export { labToRgb, rgbToLab, type Lab } from "./cielab.js";

export type { AreaPlate, BuildPlatesOptions } from "./plates.js";
export { buildAreaPlates, isPlateArea } from "./plates.js";

export type { AreaTiles, TiledArea } from "./area-tiles.js";
export { AREA_RIM_REACH_M, buildAreaTiles } from "./area-tiles.js";

export type {
  BuildStreetLightsOptions,
  StreetLightPart,
} from "./street-light.js";
export {
  STREET_LIGHT_STRIDE,
  buildStreetLights,
  joinStreetLights,
  streetGlow,
} from "./street-light.js";

export type { BuildRoadsOptions, RoadRibbon } from "./roads.js";
export {
  buildRoads,
  isBridgeCrossing,
  isPedestrianPath,
  isRoad,
  roadWidthM,
} from "./roads.js";

export type { BuildPoiOptions, PoiMarker } from "./poi.js";
export { LAYOUT_REACH_M } from "./furniture-layout.js";
export { POI_KEYS, buildPoiMarkers, isPoiNode, poiKind } from "./poi.js";

export type { PoiModel } from "./poi-models.js";
export { POI_FALLBACK_MODEL, POI_MODELS, poiModelFor } from "./poi-models.js";
// The variant registry (`CHOSEN_VARIANTS`, `POI_VARIANTS`, `poiVariantsFor`,
// `markerHeightFor`, `LIKED_VARIANTS`, `VARIANT_SOURCES`) was DELETED once the
// chosen models were adopted into `POI_MODELS`. It existed to let the gallery
// show candidate models beside the shipped ones; the choice is made, the
// winners are the shipped models, and the losers are in git history.
// `poi-building-overlap.ts` was DELETED. It suppressed a POI marker standing
// inside a building already extruded — a rule that ran out of subjects when the
// symbol port made every building-scale marker a 2.5 m symbol, and whose real
// successor is `poi-hosts.ts`: the same containment test, for a far wider set
// of markers, deciding between three outcomes rather than two.
export type {
  HostCandidate,
  HostableMarker,
  PlacedMarker,
  PoiHostAnchor,
  PoiHostLayer,
  PoiPlacement,
} from "./poi-hosts.js";
export {
  annotatePoiHosts,
  dropHostedDuplicates,
  footprintAnchor,
  hostDerivedMarkers,
  HOST_CLEARANCE_M,
  hostMatches,
  hostScale,
  resolvePoiPlacement,
} from "./poi-hosts.js";
export { TALL_STRUCTURE_KINDS, isTallStructure } from "./tall-structures.js";
export {
  box,
  canopy,
  composed,
  hut,
  postWithHead,
  prism,
  slabOnLegs,
} from "./poi-primitives.js";

export type {
  BuildTreesOptions,
  TreeClass,
  TreeInstances,
  TreeKey,
  TreePlacement,
  TreeVariant,
} from "./trees.js";
export {
  DEFAULT_CROWN_RATIO,
  DEFAULT_TREE_HEIGHT_M,
  MAX_TREE_CROWN_M,
  MAX_TREE_HEIGHT_M,
  TREE_COLOUR_JITTER,
  TREE_PALETTE,
  buildTrees,
  isTree,
  packInstances,
  treeClass,
  treeColour,
} from "./trees.js";
// The shared deterministic hash. It lived in `trees.ts` until POI
// markers took the same variation; see `stable-jitter.ts` for why one copy matters.
export {
  POI_SCALE_JITTER,
  stableHash,
  stablePoiScale,
  stableRotationY,
  unit,
} from "./stable-jitter.js";

// Which mapped feature a forest tree is invented for (wood, orchard, row).
export type { CosmeticTreeSource } from "./tree-grid.js";
export { cosmeticTreeSource } from "./tree-grid.js";
// Invented trees per zoom-16 map tile, packed 16 bytes a tree for drawing
// without matrices; positions come from the shared grid (`tree-grid.ts`).
export type {
  ForestArea,
  ForestTile,
  ForestTileInput,
  ForestTileOptions,
  ForestTileResult,
  InventedForestTree,
} from "./forest-tiles.js";
export {
  DEFAULT_FOREST_TILE_OPTIONS,
  FOREST_EXCLUSION_REACH_M,
  FOREST_MAX_LAT,
  FOREST_TILE_ZOOM,
  buildForestTile,
  forestTileBounds,
  forestTileCacheKey,
  forestTileCentre,
  forestTileFetchCells,
  forestTileKey,
  forestTileOutsideWindow,
  forestTileReachBounds,
  forestTileTransform,
  forestTilesAround,
  forestTreeLatLng,
  inventForestTrees,
  reheightForestTile,
} from "./forest-tiles.js";
// A worker's forest tile queue and byte-bounded cache over `buildForestTile`.
export type {
  ForestProvider,
  ForestProviderOptions,
  ForestTileReply,
  ForestWorld,
} from "./forest-provider.js";
export { createForestProvider } from "./forest-provider.js";
// The features that can change one forest tile, picked from a whole city.
export type { ForestFeatureIndex } from "./forest-feature-index.js";
export { createForestFeatureIndex } from "./forest-feature-index.js";
export type {
  ForestLeaf,
  ForestSource,
  ForestTreeFields,
  PackedForestTrees,
} from "./forest-tile-pack.js";
export {
  FOREST_MAX_HEIGHT_M,
  FOREST_MAX_OFFSET_M,
  FOREST_MAX_WIDTH_M,
  FOREST_TREE_BYTES,
  FOREST_TREE_WORDS,
  decodeForestTree,
  forestTreeCount,
  forestTreeGround,
  packForestTrees,
  setForestTreeGround,
  writeForestTree,
} from "./forest-tile-pack.js";
export type { CityColourScheme } from "./colour-scheme.js";
export {
  DEFAULT_CITY_COLOUR_SCHEME,
  FOREST_MAX_TONES,
  MAX_CITY_LOOKS,
  PAINTED_CITY_PALETTE,
  PAINTED_TONES,
  validateCityColourScheme,
} from "./colour-scheme.js";
export type {
  BuildGroundTintOptions,
  GroundClass,
  GroundTint,
  GroundTintLook,
} from "./ground-tint.js";
export {
  buildGroundTint,
  DEFAULT_GROUND_RGB,
  DEFAULT_GROUND_TINT_TEXEL_M,
  groundClassOf,
  groundTintBox,
  isPedestrianArea,
  DEFAULT_LAND_USE_RGB,
  GROUND_CLASS_NAMES,
  GROUND_TINT_PALETTE_LENGTH,
} from "./ground-tint.js";
export type { LevelWater } from "./level-water.js";
export {
  createLevelWater,
  levelledByAmong,
  openWaterAmong,
} from "./level-water.js";
export type { WaterSurfaceMesh, WaterSurfaceOptions } from "./water-surface.js";
export { buildWaterSurface } from "./water-surface.js";
export { SHORE_REACH_M } from "./water-banks.js";
export { WATER_WAVES } from "./water-kinds.js";
export type { WaterPillar } from "./water-wakes.js";
export type { CityDetails, CityDetailsOptions } from "./city-details.js";
export { buildCityDetails } from "./city-details.js";
export type { NearDetailMesh } from "./near-details.js";
export { NEAR_BLOCK_FIELDS, REACH_UNIT_M } from "./near-details.js";
export type { CityLife, CityLifeOptions } from "./city-life.js";
export { buildCityLife, lifeBuffers } from "./city-life.js";
export type {
  NearCopy,
  NearModel,
  NearModelId,
  NearModelKind,
  NearModelKindOptions,
  NearModels,
} from "./near-models.js";
export {
  COPY_TINT,
  NEAR_COPY_FIELDS,
  NEAR_CORNER_FIELDS,
  NearModelBuilder,
} from "./near-models.js";
export type {
  CityExtra,
  CityExtraName,
  CityExtras,
  CityExtrasAsked,
} from "./city-extras.js";
export {
  chooseCityExtras,
  CITY_EXTRAS,
  cityExtrasInAr,
} from "./city-extras.js";
export type { Graves } from "./graves.js";
export {
  GRAVE_BLOCK_FIELDS,
  GRAVE_LOOK_FIELDS,
  GRAVE_OUTLINES,
} from "./graves.js";
export type { FountainJet, FountainJetOptions } from "./fountain-jets.js";
export { fountainJets } from "./fountain-jets.js";
export {
  deriveFieldBoundary,
  deriveFieldTones,
  deriveMeadowTones,
  FIELD_TONE_COUNT,
  MEADOW_TONE_COUNT,
} from "./field-parcels.js";
export type { City, CityGround, CityOptions, CityRoadOptions } from "./city.js";
export {
  buildCity,
  buildCityGroundTint,
  buildCitySteps,
  cityGround,
} from "./city.js";
export { runSteps, type Steps } from "./steps.js";
export { shellRandFor } from "./shell-rand.js";
export type {
  BuildStreetFurnitureOptions,
  FurnitureGuess,
  FurnitureKind,
  FurnitureModel,
  FurniturePlacement,
} from "./street-furniture.js";
export {
  FURNITURE_DEFAULT_HEIGHT_M,
  FURNITURE_KINDS,
  MAX_FURNITURE_HEIGHT_M,
  buildStreetFurniture,
  compassYawRad,
  furnitureModelOf,
  furnitureWithinCut,
} from "./street-furniture.js";
export type { CityTraffic, CityTrafficOptions } from "./city-traffic.js";
export { buildCityTraffic } from "./city-traffic.js";
export { PARKED_FIELDS } from "./parked-cars.js";
export type { TrafficNetwork } from "./traffic-network.js";
export type { TrafficFlow, TrafficFlowOptions } from "./traffic-flow.js";
export {
  createTrafficFlow,
  isCrossingTaken,
  lightAt,
  MOVING_FIELDS,
} from "./traffic-flow.js";
export type { VehicleArea, VehicleKind } from "./vehicle-kinds.js";
export {
  drivesLeft,
  VEHICLE_KINDS,
  VEHICLE_SIZE_M,
  vehicleAreaAt,
  vehicleNumber,
} from "./vehicle-kinds.js";
