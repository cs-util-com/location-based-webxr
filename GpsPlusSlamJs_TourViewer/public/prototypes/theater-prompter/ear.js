// When has a line been said? From how loud the microphone is, 50 times a
// second. It does not know words: a line is over when enough was said for its
// length and then nothing for a moment. The less was said, the longer it
// waits, so that somebody who stops to think keeps the line, and somebody who
// speaks fast still gets to its end. Pure: time comes in with each value.

/** One value of loudness, seconds. */
export const FRAME_S = 0.02;

/** Chosen with sweep.js; NOTES.md has the numbers. */
export const EAR = Object.freeze({
  /** Quiet for so long after the last word of a full line, seconds. */
  quietS: 0.8,
  /** Quiet for so long where only just enough was said, seconds. */
  longQuietS: 2.5,
  /** A voice is so much louder than the room, dB. */
  marginDb: 8,
  /** Just enough, and a full line: parts of the estimated time. */
  enough: 0.5,
  full: 0.9,
});

/** The rate that "enough" is measured with until the person's own is known,
 *  groups of vowels a second. Slower than the 6 that a silent line runs with:
 *  too short an estimate takes half a line for a whole one. */
export const LISTEN_RATE = 4;

/** Below this nothing is a voice, however quiet the room, dB of full scale. */
const LEAST_DB = -58;
/** So much louder than the other figure's voice as the phone hears it, dB. */
const OVER_ECHO_DB = 6;
/** The part of a line after which the next figure falls into it. */
const CUT_AFTER = 0.8;
/** The room's noise is the low tenth of the last seconds. */
const ROOM_S = 6;
const ROOM_PART = 0.1;
/** Of so many values so many must be loud: a thump is shorter. */
const RECENT = 6;
const LOUD_OF_RECENT = 4;
/** Shorter gaps belong to speaking: the t in "crown to" is silent too. */
const BRIDGE_S = 0.35;

/**
 * @param {Partial<typeof EAR>} options
 */
export function createEar(options = {}) {
  const { quietS, longQuietS, marginDb, enough, full } = { ...EAR, ...options };
  const room = [];
  let roomDb = null;
  let count = 0;
  let recent = [];
  let line = null;
  let heard = null;
  let now = 0;

  function learnRoom(db) {
    room.push(db);
    if (room.length > ROOM_S / FRAME_S) room.shift();
    // Five times a second is often enough for a room.
    if (count++ % 10 === 0) roomDb = [...room].sort((a, b) => a - b)[Math.floor(room.length * ROOM_PART)];
  }

  /** How long it must be quiet now for the line to be over. */
  function quietNeeded() {
    const part = heard.saidS / line.needS;
    if (part < enough) return Infinity;
    const missing = Math.max(0, (full - part) / (full - enough));
    return quietS + Math.max(0, longQuietS - quietS) * missing;
  }

  return {
    /** From now on it is the person's turn: `needS` is how long the words
     *  take by estimate; `isCut`: somebody falls into this line. */
    listen({ needS, isCut = false }) {
      line = { needS, isCut };
      heard = null;
      recent = [];
    },
    /** The loudness `db` at `t`. `echoDb`: how loud the other figure's voice
     *  arrives, while it sounds. */
    hear(t, db, echoDb = null) {
      now = t;
      // The other figure's voice is no part of the room.
      if (echoDb === null) learnRoom(db);
      const least = Math.max(LEAST_DB, (roomDb ?? db) + marginDb, echoDb === null ? -Infinity : echoDb + OVER_ECHO_DB);
      recent.push(db > least ? t : null);
      if (recent.length > RECENT) recent.shift();
      const loud = recent.filter((at) => at !== null);
      if (line === null || recent.at(-1) === null || loud.length < LOUD_OF_RECENT) return;
      if (heard === null) heard = { fromS: loud[0], toS: t, saidS: t - loud[0] };
      else {
        const gap = t - heard.toS;
        heard = { ...heard, toS: t, saidS: heard.saidS + (gap <= BRIDGE_S ? gap : t - loud[0]) };
      }
    },
    /** Since `listen`: first and last voice, and the seconds spoken in
     *  between; null when nothing was. */
    get heard() {
      return heard;
    },
    /** What `listen` was given: seconds of speaking for the whole line. */
    get needS() {
      return line?.needS ?? null;
    },
    /** Whether a voice sounds just now. */
    get isSpeaking() {
      return heard !== null && now - heard.toS < BRIDGE_S;
    },
    get isOver() {
      if (line === null || heard === null) return false;
      if (line.isCut && heard.saidS >= CUT_AFTER * line.needS) return true;
      return now - heard.toS >= quietNeeded();
    },
    /** The noise of the room, dB; null before anything was heard. */
    get roomDb() {
      return roomDb;
    },
  };
}
