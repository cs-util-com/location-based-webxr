/**
 * The store-to-visuals bridge lives in `composition/store-subscribers.ts`,
 * since it imports `visualization/`; it is re-exported here so the
 * published `gps-plus-slam-app-framework/state/store-subscribers` path
 * keeps working.
 *
 * @see store-subscribers.ts.md
 */
export * from '../composition/store-subscribers.js';
