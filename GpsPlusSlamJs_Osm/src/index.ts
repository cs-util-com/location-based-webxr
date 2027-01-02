/**
 * `osm-h3` — OpenStreetMap → H3 affordance index.
 *
 * Pure data: no Three.js, no AR, no framework dependency, and the only runtime
 * dependency is `h3-js` (a peer). Persistence and workers are injected by the
 * consumer, never imported here.
 */

export * from "./model/index.js";
export * from "./spatial/index.js";
export * from "./source/index.js";
export * from "./rules/index.js";
export * from "./score/index.js";
export * from "./regions/index.js";
export * from "./region/index.js";
export * from "./elevation/index.js";
export * from "./mesh/index.js";
export * from "./places/index.js";
export * from "./nav/index.js";
export * from "./city/index.js";
