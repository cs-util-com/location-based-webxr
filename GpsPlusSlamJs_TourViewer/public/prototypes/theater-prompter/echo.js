// How much of the other figure's voice comes back through the microphone:
// from the speaker, through the room. Pure.

/** Closer to the noise of the room than this it is not to be heard, dB. */
const LIKE_ROOM_DB = 6;
/** So far below the person's own voice it does not disturb a recording, dB. */
const FAR_BELOW_DB = 20;

/** How loud a voice is in these values of dB: that of its loud parts, or of
 *  its loudest with a `part` near 1. Null without values. */
export function levelOf(db, part = 0.8) {
  if (db.length === 0) return null;
  return [...db].sort((a, b) => a - b)[Math.floor(db.length * part)];
}

/**
 * @param {{ echoDb: number|null, roomDb: number|null, ownDb: number|null }} levels
 * @returns {{ verdict: "none"|"faint"|"clear", overRoomDb: number, belowOwnDb: number|null }|null}
 *   null when nothing was measured
 */
export function echoOf({ echoDb, roomDb, ownDb }) {
  if (echoDb === null || roomDb === null) return null;
  const overRoomDb = Math.round(echoDb - roomDb);
  const belowOwnDb = ownDb === null ? null : Math.round(ownDb - echoDb);
  const isFar = belowOwnDb !== null && belowOwnDb >= FAR_BELOW_DB;
  const verdict = overRoomDb < LIKE_ROOM_DB ? "none" : isFar ? "faint" : "clear";
  return { verdict, overRoomDb, belowOwnDb };
}
