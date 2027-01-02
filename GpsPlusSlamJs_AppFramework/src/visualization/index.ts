/**
 * Visualization module — Three.js markers, Leaflet map overlay, alignment lerping, camera follower.
 */

// --- alignment-lerper ---
export {
  type AlignmentLerper,
  createAlignmentLerper,
} from './alignment-lerper.js';

// --- ar-world-group-alignment ---
export {
  type ArWorldGroupAlignmentOptions,
  type ArWorldGroupAlignmentHandle,
  enableArWorldGroupAlignment,
} from './ar-world-group-alignment.js';

// --- camera-follower ---
export {
  type CameraFollower,
  createCameraFollower,
} from './camera-follower.js';

// --- css3d-renderer-manager ---
export {
  type Css3dRendererManager,
  createCss3dRendererManager,
} from './css3d-renderer-manager.js';

// --- diamond-entrance ---
export {
  DIAMOND_ENTRANCE,
  DIAMOND_ENTRANCE_SETTLED,
  type DiamondEntranceOptions,
  type DiamondEntranceState,
  computeDiamondEntrance,
} from './diamond-entrance.js';

// --- diamond-marker-texture ---
export {
  DEFAULT_DIAMOND_HALO,
  DIAMOND_GEOMETRY,
  type DiamondMarkerTexture,
  type DiamondMarkerTextureOptions,
  createDiamondMarkerTexture,
} from './diamond-marker-texture.js';

// --- gps-compass-cubes ---
export {
  COMPASS_CUBE_SIZE,
  COMPASS_CUBE_DISTANCE,
  type GpsCompassCubes,
  createGpsCompassCubes,
} from './gps-compass-cubes.js';

// --- frustum-visibility ---
export {
  buildCameraFrustum,
  isObjectInCameraFrustum,
  isPointInCameraFrustum,
  isSphereInCameraFrustum,
} from './frustum-visibility.js';

// --- frame-conversions ---
export { nueToArLocal, worldNueToGps } from './frame-conversions.js';

// --- hit-test-reticle ---
export {
  type HitMatrix,
  createReticleMesh,
  updateReticle,
} from './hit-test-reticle.js';

// --- gps-anchor ---
export {
  type GpsAnchor,
  type GpsAnchorMode,
  type GpsAnchorOptions,
  type GpsAnchorPhase,
  type GpsAnchorSamplePoint,
  type GpsAnchorStartup,
  createGpsAnchor,
} from './gps-anchor.js';

// --- gps-event-markers ---
export { GpsEventVisualizer, gpsEventVisualizer } from './gps-event-markers.js';

// --- occlusion-mesh (persistent depth-only occluder of the occupancy grid) ---
export {
  type OcclusionMeshOptions,
  type OcclusionMeshTriangles,
  type OccluderDebugStyle,
  OCCLUDER_DEBUG_STYLES,
  OcclusionMesh,
} from './occlusion-mesh.js';

// --- ar-shadows (virtual shadows on the reconstructed room, automatic) ---
export {
  AR_SHADOWS,
  type ArShadows,
  type ArShadowsFrame,
  type ArShadowsOptions,
  type ArShadowsRenderer,
  type ShadowCastingLight,
  type ShadowReception,
  createArShadows,
  shadowReception,
} from './ar-shadows.js';

// --- shadow-receiver (the shadow-only receiver recipe) ---
export {
  type ShadowReceiverOptions,
  createShadowPlane,
} from './shadow-receiver.js';

// --- occupancy-cubes-visualizer (instanced debug cubes of the occupancy grid) ---
export {
  type OccupancyGridSource,
  type ViewerPose,
  type OccupancyCubesVisualizerOptions,
  OccupancyCubesVisualizer,
  pickNearestSubset,
} from './occupancy-cubes-visualizer.js';

// --- leaflet-map-overlay ---
export {
  DEFAULT_LEAFLET_MAP_SIZE_PX,
  DEFAULT_WORLD_SIZE,
  DEFAULT_Z_OFFSET,
  type LeafletMapOverlayOptions,
  LeafletMapOverlay,
} from './leaflet-map-overlay.js';

// --- flat-leaflet-map (plain 2D Leaflet map, no CSS3D/AR embedding) ---
export {
  type FlatLeafletMapOptions,
  type FlatLeafletMapInstance,
  createFlatLeafletMap,
} from './flat-leaflet-map.js';

// --- waypoint-marker-status (pure waypoint -> marker view-model mapping) ---
export {
  type MapWaypointPosition,
  type MapWaypointInput,
  type WaypointMarkerStatus,
  type WaypointMarkerViewModel,
  computeMarkerViewModels,
} from './waypoint-marker-status.js';

// --- lerp-utils ---
export { DEFAULT_LERP_RATE, clampedAlpha } from './lerp-utils.js';

// --- map-data (shared trajectory model) ---
export { type MapData, type MapDataInput, buildMapData } from './map-data.js';

// --- pointer-picking (engine-free desktop raycast helper) ---
export {
  type Ndc,
  type ElementRect,
  pointerToNdc,
  raycastPointer,
  pickWorldPoint,
} from './pointer-picking.js';

// --- perf-stats-overlay (shared Stats.js FPS/MS/MB panel row) ---
export {
  type PerfStatsInstance,
  type PerfStatsOverlayOptions,
  type PerfStatsOverlayHandle,
  createPerfStatsOverlay,
} from './perf-stats-overlay.js';

// --- accuracy-circles (shared per-event GPS accuracy circles) ---
export {
  type AccuracyCircleSample,
  ACCURACY_CIRCLE_FILL_OPACITY,
  ACCURACY_CIRCLE_STROKE_OPACITY,
  ACCURACY_CIRCLE_WEIGHT,
  addAccuracyCircles,
} from './accuracy-circles.js';

// --- map-overlay-draw (shared trajectory drawing routine) ---
export {
  type DrawMapDataOptions,
  type DrawnMapData,
  RAW_GPS_COLOR,
  FUSED_PATH_COLOR,
  ALIGNMENT_SNAPSHOT_COLOR,
  USER_POSITION_COLOR,
  MAP_PATH_POLYLINE_WEIGHT,
  MAP_PATH_POLYLINE_OPACITY,
  drawMapData,
} from './map-overlay-draw.js';

// summary-map-shell and osm-tile-layer are deliberately NOT re-exported
// here either: their consumers deep-import them, and the Tour Viewer imports
// the shell DYNAMICALLY so its visitors never download Leaflet.

// --- ground-paint (painted-ground shader patch and its CPU mirror) ---
export {
  type GroundPaintFrame,
  type GroundPaintPlane,
  type GroundPaintSettings,
  type GroundPaintState,
  type GroundPaintUniforms,
  configureGroundPaint,
  createGroundPaintPlane,
  createGroundPaintUniforms,
  GROUND_PAINT,
  groundPaintFactor,
  installGroundPaint,
  PAINT_PERIOD_M,
} from './ground-paint.js';

// --- standing-figure ---
export {
  type FigureFrame,
  type FigurePose,
  type StandingFigure,
  type StandingFigureOptions,
  createStandingFigure,
} from './standing-figure.js';

// --- text-sprite ---
export {
  type TextSprite,
  type TextSpriteOptions,
  createTextSprite,
} from './text-sprite.js';

// frame-texture-decoder is deliberately NOT re-exported here: every consumer
// deep-imports `visualization/frame-texture-decoder` (this barrel feeds the
// package-root `export *`, and the shared helpers stay off the root
// export surface; the barrel is also unusable in node unit tests — leaflet).

// --- wayfinding-hud (frustum-locked target indicators as camera children) ---
export {
  type WayfindingHud,
  type WayfindingHudOptions,
  DEFAULT_WAYFINDING_HUD,
  DEFAULT_CIRCLE_ENTRANCE,
  type CircleEntranceOptions,
  type EntranceStats,
  createWayfindingHud,
  validateWayfindingHudOptions,
} from './wayfinding-hud.js';

// --- wayfinding-targets (the HUD's getTargets() boundary triage, pure) ---
export {
  type ResolvedTarget,
  type TargetResolver,
  type TargetResolverOptions,
  createTargetResolver,
} from './wayfinding-targets.js';

// --- wayfinding-placement (pure seam of the wayfinding HUD) ---
export {
  type TargetPlacement,
  type TargetPlacementInput,
  type TargetPlacementState,
  type ArrowPlacement,
  type CirclePlacement,
  type HiddenPlacement,
  computeTargetPlacement,
  formatDistanceLabel,
  getHudFrustumExtents,
} from './wayfinding-placement.js';

// --- three-dispose ---
export {
  type DisposeOptions,
  disposeObject3D,
  disposeMeshArray,
} from './three-dispose.js';

// --- vis-colors ---
export { VIS_COLORS } from './vis-colors.js';
