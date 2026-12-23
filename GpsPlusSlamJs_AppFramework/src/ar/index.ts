/**
 * AR module — WebXR session management, scene hierarchy, image/depth capture,
 * and QR detection/pose (the `qr/` subdirectory, re-exported below).
 */

// --- ar-crash-isolation (XR session-negotiation diagnostic flags) ---
export {
  type ArCrashIsolationOptions,
  DEFAULT_AR_CRASH_ISOLATION,
  validateArCrashIsolationOptions,
} from './ar-crash-isolation.js';

// --- captured-camera-frame ---
export {
  type CapturedCameraFrame,
  capturedCameraFrame,
  poseFromArPose,
} from './captured-camera-frame.js';

// --- camera-blit-capture ---
export {
  type CameraBlitCaptureConfig,
  type CaptureTiming,
  DEFAULT_BLIT_CONFIG,
  computeCaptureSize,
  computeAspectFitSize,
  CameraBlitCapture,
  type RgbaFrame,
  rgbaImageToJpegBlob,
} from './camera-blit-capture.js';

// --- capability-checker ---
export {
  type CapabilitySupport,
  type CapabilityMessageOptions,
  isFullySupported,
  capabilityMessage,
} from './capability-checker.js';

// --- chromium-camera-access-workaround ---
export {
  type ChromiumProjectionLayerWorkaroundResult,
  type ChromeVersion,
  BASELAYER_WINDOW_MIN,
  BASELAYER_WINDOW_MAX,
  applyChromiumProjectionLayerWorkaround,
  parseChromeVersion,
  needsBaseLayerPersistence,
} from './chromium-camera-access-workaround.js';

// --- capture-failure-tracker ---
// The preset returns the generic `FailureTracker` (exported from `utils`);
// there is deliberately no `CaptureFailureTracker` type any more.
export {
  type CaptureFailureTrackerConfig,
  DEFAULT_CAPTURE_TRACKER_CONFIG,
  CAPTURE_FAILURE_WARNING,
  createCaptureFailureTracker,
} from './capture-failure-tracker.js';

// --- depth-sampler ---
export {
  type DepthSamplerConfig,
  type DepthSamplerCallbacks,
  type DepthInfo,
  DepthSampler,
  wrapXRDepthInfo,
} from './depth-sampler.js';

// --- depth-unprojection ---
export {
  unprojectDepthPoint,
  createDepthUnprojector,
  type DepthUnprojector,
} from './depth-unprojection.js';

// --- depth-grid-lookup ---
export {
  createDepthGridLookup,
  type DepthGridLookup,
} from './depth-grid-lookup.js';

// --- qr/ (QR detection, pose, size-from-depth, aggregation, GPS vote,
// planar-pnp, detection-scheduler) — the whole sub-barrel is re-exported so
// barrel consumers are unaffected by the ar/qr/ namespace split. ---
export * from './qr/index.js';

// --- camera-frame-source (generic throttled RGBA feed for CV) ---
export {
  type CameraFrameSourceConfig,
  type CameraFrameSourceCallbacks,
  CameraFrameSource,
} from './camera-frame-source.js';

// --- bresenham3d ---
export { bresenham3d, type GridCell } from './bresenham3d.js';

// --- occupancy-grid ---
export { OccupancyGrid, type OccupancyGridOptions } from './occupancy-grid.js';

// --- floor-estimator (column-histogram + plane-fit floor under the camera) ---
export {
  type FloorEstimatorOptions,
  type FloorHit,
  type FloorEstimate,
  DEFAULT_FLOOR_QUERY_RADIUS_M,
  DEFAULT_FLOOR_MIN_BELOW_CAMERA_M,
  DEFAULT_FLOOR_MIN_SUPPORT_CELLS,
  DEFAULT_FLOOR_BAND_CELLS,
  PLAUSIBLE_HEIGHT_MIN_M,
  PLAUSIBLE_HEIGHT_MAX_M,
  estimateFloor,
} from './floor-estimator.js';

// --- elevation-offset-estimator (slew-limited weighted median + freeze
// layer over baseline-free floor-vs-terrain delta samples) ---
export {
  type ElevationOffsetSample,
  type ElevationOffsetTick,
  type ElevationOffsetFreezeOptions,
  type ElevationOffsetOptions,
  type ElevationOffsetState,
  type ElevationOffsetEstimator,
  DEFAULT_ELEVATION_OFFSET_OPTIONS,
  MAX_SLEW_DT_S,
  createElevationOffsetEstimator,
} from './elevation-offset-estimator.js';

// --- occupancy-mesher (sparse voxel Set → face-culled surface + AABB list) ---
export {
  type Aabb,
  type OccupancyMeshResult,
  type MeshOccupiedCellsOptions,
  meshOccupiedCells,
} from './occupancy-mesher.js';

// --- frame-loop ---
export { type FrameUpdate, registerFrameUpdate } from './frame-loop.js';

// --- xr-frame-loop ---
export {
  type XrFrameContext,
  type XrFrameUpdate,
  registerXrFrameUpdate,
} from './xr-frame-loop.js';

// --- hit-test-reticle-driver ---
export {
  type HitTestReticleHandle,
  type SurfacePoint,
  type HitTestReticleArgs,
  type SelectTargetRay,
  startHitTestReticle,
} from './hit-test-reticle-driver.js';

export {
  createEnvironmentMesh,
  type EnvironmentGrid,
  type EnvironmentMesh,
  type EnvironmentMeshLook,
  type EnvironmentMeshOptions,
} from './environment-mesh.js';

export {
  createMeshSurface,
  MESH_DEPTH,
  type MeshSurface,
  type MeshSurfaceStats,
} from './mesh-surface.js';

// --- xr-select-listener ---
export {
  type XrSelectListener,
  startXrSelectListener,
} from './xr-select-listener.js';

// --- enable-gps-ar ---
export {
  type EnableGpsArStatus,
  type EnableGpsArState,
  type EnableGpsArConfig,
  type EnableGpsArResult,
  type EnableGpsArDeps,
  type EnableGpsArController,
  createEnableGpsArController,
} from './enable-gps-ar.js';

// --- image-quality (pure blur/blackness metrics + drop/retry verdict policy) ---
export {
  type QualityFilterConfig,
  type BlurMetricId,
  BLUR_METRIC_IDS,
  DEFAULT_QUALITY_FILTER,
  QUALITY_FILTER_CONSTRAINTS,
  validateQualityFilterConfig,
  DEFAULT_SHARPNESS_HISTORY_SIZE,
  DEFAULT_SHARPNESS_MIN_SAMPLES,
  type QualityRejectReason,
  type QualityVerdict,
  sharpnessScore,
  highFrequencyEnergyRatio,
  blurMetricScorer,
  rgbaToGrayscale,
  meanLuminance,
  ImageQualityGate,
} from './image-quality.js';

// --- image-capture ---
export {
  MIN_VALID_IMAGE_BYTES,
  type ImageCaptureConfig,
  DEFAULT_CAPTURE_CONFIG,
  type CapturedImage,
  type CapturedFrame,
  type FrameQualityVerdict,
  type ImageCaptureCallbacks,
  ImageCaptureManager,
} from './image-capture.js';

// --- replay-scene ---
export {
  type CameraMode,
  type ReplaySceneState,
  initReplayScene,
  disposeReplayScene,
  getReplayState,
  updateOrbitTarget,
  getCameraMode,
  getCameraFollower,
  applyReplayAlignment,
  toggleCameraMode,
} from './replay-scene.js';

// --- scene-node-names ---
export { SCENE_NODE } from './scene-node-names.js';

// --- webxr-session ---
export {
  initAR,
  endARSession,
  type ArSessionCallbacks,
  type SessionEndInfo,
  // EXPORTED 2026-08-12 because it is part of `initAR`'s public contract and a
  // consumer could not name it: `ArSessionCallbacks.tracking.store` requires
  // this shape, so an app typing its own store dependency had to either
  // re-declare the interface or widen to `SubscribableStore` and fail to
  // compile on the missing `dispatch`.
  type TrackingSubscribableStore,
  rebindTrackingStore,
  startImageCapture,
  stopImageCapture,
  getImageCaptureFrameCount,
  startDepthCapture,
  stopDepthCapture,
  getDepthSampleCount,
  startCameraFrameCapture,
  stopCameraFrameCapture,
  getCameraFrameCount,
  type CameraFrameCaptureConfig,
  registerCameraFrameConsumer,
  type CameraFrameConsumerConfig,
  getScene,
  getArWorldGroup,
  getCamera,
  getRenderer,
  getCurrentArPose,
  getDepthInfoFromFrame,
  type SessionFeatureOptions,
} from './webxr-session.js';

// --- webxr-support-probe ---
export {
  probeImmersiveArSupport,
  probeImmersiveArSupportOutcome,
  WEBXR_SUPPORT_PROBE_TIMEOUT_MS,
  type ImmersiveArProbeOutcome,
  type XrSystemLike,
} from '../sensors/webxr-support-probe.js';

// --- tour-manifest / tour-archive (`tour.json`: placed content with exact
// geo poses, and where it lives in a tour archive) ---
export {
  TOUR_MANIFEST_VERSION,
  TOUR_MANIFEST_MINOR,
  TOUR_OBJECT_RECORD_FORMAT,
  type TourManifest,
  type TourAsset,
  type TourAssetKind,
  type TourAudioBlock,
  type TourBlock,
  type TourBlockDrop,
  type TourBlockKind,
  type TourBlockView,
  type TourCharacter,
  type TourCharacterBlock,
  type TourCharacterDrop,
  type TourCharacterView,
  type TourChoiceOption,
  type TourLongTextBlock,
  type TourNarration,
  type TourModelAnimation,
  type TourModelBlock,
  type TourModelNote,
  type TourModelSection,
  type TourModelVector,
  type TourModelWorldView,
  type TourOrder,
  type TourPictureBlock,
  type TourQuiz,
  type TourQuizAnswer,
  type TourQuizOption,
  type TourShortTextBlock,
  type TourStation,
  type TourChildDrop,
  type TourChoice,
  type TourQuizEntry,
  type TourStationChild,
  type TourStory,
  type TourStoryBlock,
  type TourStoryChild,
  type TourStepAdvance,
  type TourVideoBlock,
  type TourObject,
  type TourObjectRecord,
  type TourPin,
  type TourLectern,
  type TourReadingSign,
  type TourPicture,
  type TourModel,
  type TourObjectKind,
  type TourLocalPose,
  TourManifestOlderFormatError,
  TourManifestValidationError,
  createEmptyTourManifest,
  parseTourManifest,
  parseTourObject,
  serializeTourManifest,
  tourObjectRecord,
  type TourManifestDrop,
  type TourManifestReadOptions,
  type TourStationDrop,
} from './tour-manifest.js';
export {
  composeTourFolderPath,
  composeTourFolderPose,
  decomposeTourFolderPath,
  decomposeTourFolderPose,
} from './tour-folder-pose.js';
export {
  geoPoseRotation,
  itemGeoPose,
  localPoseOf,
  tourFreeBlocks,
  tourFreeEntries,
  tourObjectBlock,
  type TourFreeEntry,
  tourObjects,
} from './tour-station-pose.js';
export { TOUR_ITEM_MAX_OFFSET_M } from './tour-items.js';
export {
  TOUR_BLOCK_TEXT_RULES,
  TOUR_BLOCK_VIEWS,
  TOUR_CHARACTER_VIEWS,
  TOUR_MODEL_ANIMATION_RULES,
  TOUR_MODEL_MAX_NOTES,
  TOUR_MODEL_MAX_SECTIONS,
  TOUR_MODEL_MAX_SIZE_M,
  TOUR_MODEL_MIN_DIRECTION_LENGTH,
  TOUR_MODEL_MIN_SIZE_M,
  TOUR_MODEL_NOTE_RULES,
  TOUR_MODEL_SECTION_RULES,
  TOUR_MODEL_SPACE_MAX,
  TOUR_MODEL_WORLD_VIEWS,
  TOUR_FREE_BLOCK_VIEWS,
  TOUR_WORLD_VIEWS,
  TOUR_PICTURE_MAX_WIDTH_M,
  TOUR_PICTURE_VIEWPOINT_VIEWS,
  TOUR_VIDEO_VIEWPOINT_VIEWS,
  tourSeenFromViewpoint,
  type TourPictureViewpoint,
  TOUR_NARRATION_MAX_DURATION_MS,
  TOUR_NARRATION_RULES,
  TOUR_PICTURE_MIN_WIDTH_M,
  tourTextCount,
} from './tour-blocks.js';
export {
  TOUR_TIMING_FOLDER,
  TOUR_TIMING_MAX_ANCHORS,
  TOUR_TIMING_MAX_BYTES,
  TOUR_TIMING_MAX_SEGMENTS,
  TourTimingError,
  parseTourTiming,
  parseTourTimingText,
  tourTimingEntryName,
  tourTimingStaleReason,
  type TourTiming,
  type TourTimingAnchor,
  type TourTimingGranularity,
  type TourTimingSegment,
  type TourTimingSource,
  type TourTimingText,
} from './tour-timing.js';
export {
  isStory,
  isTourBlockChild,
  isTourFolder,
  tourChildPlace,
  tourStationBlocks,
  tourStationChildIds,
  tourStationStoryBlocks,
  tourStories,
  tourStoryBlocks,
} from './tour-story.js';
export {
  TOUR_CONTACT_MAX_CHARS,
  TOUR_DESCRIPTION_MAX_CHARS,
  TOUR_TITLE_MAX_CHARS,
  checkTourContact,
  checkTourCover,
  checkTourDescription,
  checkTourTitle,
  parseTourDetails,
  tourContactHref,
  tourCoverEntry,
  tourImageIds,
  type TourDetailCheck,
  type TourDetails,
  type TourDetailsDrop,
  type TourDetailsField,
  type TourImages,
} from './tour-details.js';
export {
  TOUR_MANIFEST_ENTRY,
  TOUR_CONTENT_FOLDER,
  tourContentEntryName,
  tourManifestEntryOf,
  readTourManifestFromEntries,
} from './tour-archive.js';

// --- webxr-nue-basis ---
export { WEBXR_TO_NUE } from './webxr-nue-basis.js';

// --- nue-webxr-conversions (component form of the same basis change) ---
export { nueToWebXR, nueQuaternionToWebXR } from './nue-webxr-conversions.js';

// --- xr-camera-texture ---
export {
  type CameraTextureResult,
  type XRCameraLike,
  type RendererLike,
  acquireCameraTexture,
} from './xr-camera-texture.js';

// --- xr-error-handler ---
export {
  XR_ERROR_MESSAGES,
  XR_ERROR_MESSAGE_UNKNOWN,
  getXrErrorMessage,
} from './xr-error-handler.js';
