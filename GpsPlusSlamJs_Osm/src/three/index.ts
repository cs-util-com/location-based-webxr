/**
 * `osm-h3/three`: the city as three.js objects. A separate entry
 * point so the package's core stays free of three.js; three is an optional peer, needed only here.
 */
export type {
  LookObjectOptions,
  TreeForm,
  TreeObjectOptions,
} from "./city-objects.js";
export {
  buildingObjects,
  cityObjects,
  disposeCityObjects,
  geometryFrom,
  ROAD_GLOW_ATTRIBUTE,
  roadObjects,
  setTreeLookWeights,
  treeObjects,
} from "./city-objects.js";
export {
  repackTreeLod,
  TREE_LOD_NEAR_M,
  TREE_LOD_REPACK_M,
} from "./trunk-trees.js";
export { repackBeforeRender, repackInstancesFor } from "./before-render.js";
export { areaObject } from "./area-object.js";
export type { SightEye } from "./instance-sight.js";
export { liftInstanceSight, limitInstanceSight } from "./instance-sight.js";
export type {
  WoodsGovernor,
  WoodsGovernorMode,
  WoodsGovernorState,
} from "./woods-governor.js";
export { createWoodsGovernor, WOODS_GOVERNOR } from "./woods-governor.js";
export type { StreetFurnitureOptions } from "./street-furniture.js";
export {
  FURNITURE_CUT_M,
  FURNITURE_REPACK_M,
  repackFurniture,
  streetFurnitureObjects,
} from "./street-furniture.js";
export type {
  AppliedGroundTint,
  ApplyGroundTintOptions,
  GroundShoreRange,
} from "./ground-tint.js";
export {
  applyGroundTint,
  GROUND_TINT_FADE_M,
  groundClassTexture,
  groundPaletteTexture,
  groundTintTexture,
} from "./ground-tint.js";
export type { NaturalGround } from "./natural-ground/natural-ground.js";
export { createNaturalGround } from "./natural-ground/natural-ground.js";
export type { GroundClimate } from "./natural-ground/tones.js";
export { treeLineAt } from "./natural-ground/tones.js";
export { groundHollows } from "./natural-ground/hollows.js";
export { modelGeometry, modelMaterial } from "./model-geometry.js";
export type { LookMix } from "./look-colours.js";
export {
  applyLookColours,
  createLookMix,
  lookDecodeTexture,
  setTrimWeights,
} from "./look-colours.js";
export type { ForestLook } from "./forest-geometry.js";
export type {
  ForestCrownSet,
  ForestRenderer,
  ForestRendererOptions,
  ForestRendererStats,
  ForestRung,
} from "./forest-renderer.js";
export {
  createForestRenderer,
  FOREST_DETAIL_M,
  FOREST_DRAW_M,
  FOREST_FAR_M,
  FOREST_NEAR_M,
} from "./forest-renderer.js";
export { FOREST_RUNGS, forestRung } from "./forest-rungs.js";
export type {
  ForestClient,
  ForestDrawer,
  ForestLayer,
  ForestLayerCounts,
  ForestLayerOptions,
  ForestLayerState,
  ForestLayerStats,
} from "./forest-layer.js";
export { createForestLayer } from "./forest-layer.js";
export type { NearModelLayer, NearModelsDrawn } from "./near-model-layer.js";
export { createNearModelLayer } from "./near-model-layer.js";
