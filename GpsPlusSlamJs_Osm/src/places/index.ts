/**
 * Places module — the corpus of sites the demo is tested and demonstrated at.
 */

export type { CorpusSite, CorpusTrait } from "./sites.js";
export { CORPUS_SITES, siteById } from "./sites.js";

// The pure half of the GeoEvent port. See geo-event.ts.md.
export type {
  BestPick,
  EventHouses,
  ClimbResult,
  RankedPeak,
  EventTile,
  GeoBounds,
  GeoEvent,
} from "./geo-event.js";
export {
  rankedPeaks,
  CANDIDATES_PER_BATCH,
  QUARTER_HOUR_MS,
  bestPickForTile,
  climbToLocalMaximum,
  newGeoEventFor,
  newGeoEventSteps,
  eventCandidates,
  nextEventTime,
} from "./geo-event.js";
