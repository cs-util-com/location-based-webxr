/**
 * The desktop replay composer lives in `composition/replay-session.ts`,
 * since it imports `visualization/` and `ar/`; it is re-exported here so
 * the published `gps-plus-slam-app-framework/state/replay-session` path
 * keeps working.
 *
 * @see replay-session.ts.md
 */
export * from '../composition/replay-session.js';
